import { randomInt, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { DEFAULT_BRANCH, isRequestError, Repository } from '@/tests/e2e/harness/repository';
import type { OctokitRestApi } from '@/types';

/**
 * Repositories whose wiki was initialized by hand, which GitHub offers no API for. They are permanent and shared by every
 * run, also those of other pull requests at the same time, so a scenario leases one.
 */
export const WIKI_REPOSITORIES = ['wiki-1', 'wiki-2', 'wiki-3', 'wiki-4', 'wiki-5'];

/** The ref that marks a repository as leased. Outside `heads/` and `tags/`, so the action under test never sees it. */
const LEASE_REF = 'e2e/lease';

/** After this long a lease no longer counts: its run was canceled. Well over what a scenario and its cleanup may take. */
const LEASE_MAX_AGE_MS = 30 * 60_000;

/** How long to wait for a free repository, and how often to look. A scenario has 15 minutes in all. */
const ACQUIRE_TIMEOUT_MS = 5 * 60_000;
const ACQUIRE_INTERVAL_MS = 10_000;

/** A repository that is leased to the caller. */
export interface Lease {
  repo: string;
  /** The commit that marks the lease, by which its holder recognizes it. */
  sha: string;
}

/**
 * Tries to lease a repository. Creating a ref, and moving one forward, are atomic on GitHub: of several runs that try at
 * the same time, one succeeds.
 *
 * @param octokit - The GitHub client
 * @param owner - The sandbox organization
 * @param repo - Name of the repository
 * @returns The lease, or `undefined` when another run has the repository
 */
async function tryAcquire(octokit: OctokitRestApi, owner: string, repo: string): Promise<Lease | undefined> {
  const repository = new Repository(octokit, owner, repo);
  let mainSha = await repository.getBranchSha(DEFAULT_BRANCH);
  if (mainSha === undefined) {
    // A new repository has no commit yet, and only the contents API can make the first one
    await octokit.rest.repos.createOrUpdateFileContents({
      owner,
      repo,
      path: 'README.md',
      message: 'chore: first commit',
      content: Buffer.from(`# ${repo}\n`).toString('base64'),
      branch: DEFAULT_BRANCH,
    });
    await repository.waitForBranch(DEFAULT_BRANCH);
    mainSha = (await repository.getBranchSha(DEFAULT_BRANCH)) as string;
  }

  const { data: main } = await octokit.rest.git.getCommit({ owner, repo, commit_sha: mainSha });
  const createLeaseCommit = async (parent: string) => {
    const { data } = await octokit.rest.git.createCommit({
      owner,
      repo,
      // Unique: two runs that try in the same second must not make the same commit, or both would succeed
      message: `chore: lease ${randomUUID()}`,
      tree: main.tree.sha,
      parents: [parent],
    });
    return data.sha;
  };

  let currentSha: string;
  try {
    const { data } = await octokit.rest.git.getRef({ owner, repo, ref: LEASE_REF });
    currentSha = data.object.sha;
  } catch (error) {
    if (!isRequestError(error, 404)) {
      throw error;
    }

    const sha = await createLeaseCommit(mainSha);
    try {
      await octokit.rest.git.createRef({ owner, repo, ref: `refs/${LEASE_REF}`, sha });
      return { repo, sha };
    } catch (createError) {
      // 422: another run created it first
      if (isRequestError(createError, 422)) {
        return undefined;
      }
      throw createError;
    }
  }

  const { data: lease } = await octokit.rest.git.getCommit({ owner, repo, commit_sha: currentSha });
  if (Date.now() - Date.parse(lease.committer.date) < LEASE_MAX_AGE_MS) {
    return undefined;
  }

  const sha = await createLeaseCommit(currentSha);
  try {
    // Fast-forward only, so this fails when another run has taken over the old lease in the meantime
    await octokit.rest.git.updateRef({ owner, repo, ref: LEASE_REF, sha });
    return { repo, sha };
  } catch (error) {
    if (isRequestError(error, 404, 422)) {
      return undefined;
    }
    throw error;
  }
}

/**
 * Leases one of the repositories with a wiki, waiting for one when all are in use. Each run starts at a random one, so
 * that they all take turns.
 *
 * @param octokit - The GitHub client
 * @param owner - The sandbox organization
 * @param start - Index of the repository to try first
 * @returns The lease
 * @throws {Error} When none becomes free in time
 */
export async function acquireWikiRepository(
  octokit: OctokitRestApi,
  owner: string,
  start = randomInt(WIKI_REPOSITORIES.length),
): Promise<Lease> {
  const order = [...WIKI_REPOSITORIES.slice(start), ...WIKI_REPOSITORIES.slice(0, start)];
  const deadline = Date.now() + ACQUIRE_TIMEOUT_MS;

  for (;;) {
    for (const repo of order) {
      const lease = await tryAcquire(octokit, owner, repo);
      if (lease !== undefined) {
        return lease;
      }
    }

    if (Date.now() > deadline) {
      throw new Error(`All of ${WIKI_REPOSITORIES.join(', ')} in ${owner} are still in use`);
    }
    await sleep(ACQUIRE_INTERVAL_MS);
  }
}

/**
 * Gives a leased repository back, unless another run has taken over the lease in the meantime.
 *
 * @param octokit - The GitHub client
 * @param owner - The sandbox organization
 * @param lease - The lease
 */
export async function releaseWikiRepository(
  octokit: OctokitRestApi,
  owner: string,
  { repo, sha }: Lease,
): Promise<void> {
  const { data } = await octokit.rest.git.getRef({ owner, repo, ref: LEASE_REF });
  if (data.object.sha === sha) {
    await octokit.rest.git.deleteRef({ owner, repo, ref: LEASE_REF });
  }
}
