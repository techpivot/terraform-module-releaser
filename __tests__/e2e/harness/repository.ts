import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { OctokitRestApi } from '@/types';
import type { RestEndpointMethodTypes } from '@octokit/plugin-rest-endpoint-methods';
import { RequestError } from '@octokit/request-error';

/** Branch a sandbox repository starts with, and the one its pull requests merge into. */
export const DEFAULT_BRANCH = 'main';

/** Marks a repository as disposable; nothing permanent in the sandbox organization may use it. */
const THROWAWAY_PREFIX = 'e2e-';

/**
 * How old a throwaway repository has to be before a later run deletes it. Scenarios delete their own, so only canceled
 * runs, and `E2E_KEEP_REPOS`, leave any behind.
 */
const LEFTOVER_MAX_AGE_MS = 3 * 24 * 60 * 60_000;

/** A file's new content, or `null` to delete the file. Text is committed as UTF-8; bytes are committed as they are. */
export type FileChange = string | Uint8Array | null;

/** File changes, by path from the root of the repository. */
export type FileChanges = Record<string, FileChange>;

type TreeEntry = RestEndpointMethodTypes['git']['createTree']['parameters']['tree'][number];

/** Whether a request failed with one of the given HTTP statuses. */
export function isRequestError(error: unknown, ...statuses: number[]): error is RequestError {
  return error instanceof RequestError && statuses.includes(error.status);
}

/** A repository in the sandbox organization, changed through the GitHub API. */
export class Repository {
  constructor(
    protected readonly octokit: OctokitRestApi,
    readonly owner: string,
    readonly name: string,
  ) {}

  /** The repository's page on GitHub. */
  get url(): string {
    return `https://github.com/${this.owner}/${this.name}`;
  }

  /** The repository, as parameters of a request. */
  protected get target(): { owner: string; repo: string } {
    return { owner: this.owner, repo: this.name };
  }

  /**
   * Returns the head commit of a branch.
   *
   * @param branch - The branch
   * @returns The commit SHA, or `undefined` when there is no such branch (yet)
   */
  async getBranchSha(branch: string): Promise<string | undefined> {
    try {
      const { data } = await this.octokit.rest.git.getRef({ ...this.target, ref: `heads/${branch}` });
      return data.object.sha;
    } catch (error) {
      // 409: the repository is still empty
      if (isRequestError(error, 404, 409)) {
        return undefined;
      }

      throw error;
    }
  }

  /**
   * Waits for a branch to exist. GitHub makes the first commit of a new repository in the background.
   *
   * @param branch - The branch
   * @throws {Error} When the branch does not appear within a minute
   */
  async waitForBranch(branch: string): Promise<void> {
    const deadline = Date.now() + 60_000;

    while ((await this.getBranchSha(branch)) === undefined) {
      if (Date.now() > deadline) {
        throw new Error(`No ${branch} branch in ${this.url} after a minute`);
      }

      await sleep(1_000);
    }
  }

  /**
   * Turns a file change into an entry of a new tree: text inline, bytes as a blob uploaded first, `null` as a deletion.
   *
   * @param path - Path of the file
   * @param content - The change
   * @returns The tree entry
   */
  private async toTreeEntry(path: string, content: FileChange): Promise<TreeEntry> {
    if (content === null) {
      return { path, mode: '100644', type: 'blob', sha: null };
    }
    if (typeof content === 'string') {
      return { path, mode: '100644', type: 'blob', content };
    }

    const { data: blob } = await this.octokit.rest.git.createBlob({
      ...this.target,
      content: Buffer.from(content).toString('base64'),
      encoding: 'base64',
    });
    return { path, mode: '100644', type: 'blob', sha: blob.sha };
  }

  /**
   * Creates a commit, without moving a branch to it.
   *
   * @param parentSha - The parent commit, which keeps its other files; without one, the commit starts a new history and
   *   holds only the given files
   * @param message - The commit message
   * @param changes - The file changes
   * @returns SHA of the new commit
   */
  private async createCommit(parentSha: string | undefined, message: string, changes: FileChanges): Promise<string> {
    // One request at a time, as GitHub asks of API clients
    const tree: TreeEntry[] = [];
    for (const [path, content] of Object.entries(changes)) {
      tree.push(await this.toTreeEntry(path, content));
    }

    let baseTree: string | undefined;
    if (parentSha !== undefined) {
      const { data: parent } = await this.octokit.rest.git.getCommit({ ...this.target, commit_sha: parentSha });
      baseTree = parent.tree.sha;
    }
    const { data: newTree } = await this.octokit.rest.git.createTree({
      ...this.target,
      tree,
      ...(baseTree === undefined ? {} : { base_tree: baseTree }),
    });
    const { data: commit } = await this.octokit.rest.git.createCommit({
      ...this.target,
      message,
      tree: newTree.sha,
      parents: parentSha === undefined ? [] : [parentSha],
    });

    return commit.sha;
  }

  /**
   * Commits file changes to a branch, creating the branch from main when it does not exist.
   *
   * @param branch - The branch
   * @param message - The commit message
   * @param changes - The file changes
   * @returns SHA of the new commit
   */
  async commit(branch: string, message: string, changes: FileChanges): Promise<string> {
    const branchSha = await this.getBranchSha(branch);
    const parentSha = branchSha ?? (await this.getBranchSha(DEFAULT_BRANCH));
    if (parentSha === undefined) {
      throw new Error(`No ${DEFAULT_BRANCH} branch in ${this.url}`);
    }

    const sha = await this.createCommit(parentSha, message, changes);
    if (branchSha === undefined) {
      await this.octokit.rest.git.createRef({ ...this.target, ref: `refs/heads/${branch}`, sha });
    } else {
      await this.octokit.rest.git.updateRef({ ...this.target, ref: `heads/${branch}`, sha });
    }

    return sha;
  }

  /**
   * Starts main over with one commit that holds the given files and no others, and no history before it.
   *
   * @param message - The commit message
   * @param files - The files
   * @returns SHA of the new commit
   */
  async replaceFiles(message: string, files: FileChanges): Promise<string> {
    if ((await this.getBranchSha(DEFAULT_BRANCH)) === undefined) {
      throw new Error(`No ${DEFAULT_BRANCH} branch in ${this.url}`);
    }

    const sha = await this.createCommit(undefined, message, files);
    await this.octokit.rest.git.updateRef({ ...this.target, ref: `heads/${DEFAULT_BRANCH}`, sha, force: true });
    return sha;
  }

  /** Deletes the repository. */
  async delete(): Promise<void> {
    await this.octokit.rest.repos.delete(this.target);
  }
}

/**
 * Creates a public repository that the run deletes again.
 *
 * @param octokit - The GitHub client
 * @param org - The sandbox organization
 * @param slug - Short kebab-case label, used in the name
 * @returns The repository's name
 */
export async function createThrowawayRepository(octokit: OctokitRestApi, org: string, slug: string): Promise<string> {
  const name = `${THROWAWAY_PREFIX}${slug}-${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
  await octokit.rest.repos.createInOrg({
    org,
    name,
    description: 'Throwaway repository of an end-to-end test.',
    visibility: 'public',
    auto_init: true,
    has_issues: false,
    has_projects: false,
    has_wiki: false,
    delete_branch_on_merge: true,
  });

  return name;
}

/**
 * Deletes the throwaway repositories that earlier runs left behind, once they are old enough that nobody is still
 * looking at them.
 *
 * @param octokit - The GitHub client
 * @param org - The sandbox organization
 * @param now - The current time, in milliseconds
 * @returns Names of the deleted repositories
 */
export async function deleteLeftoverRepositories(
  octokit: OctokitRestApi,
  org: string,
  now = Date.now(),
): Promise<string[]> {
  const repositories = await octokit.paginate(octokit.rest.repos.listForOrg, { org, per_page: 100 });
  const leftovers = repositories.filter(
    ({ name, created_at: createdAt }) =>
      name.startsWith(THROWAWAY_PREFIX) && createdAt && now - Date.parse(createdAt) > LEFTOVER_MAX_AGE_MS,
  );

  const deleted: string[] = [];
  for (const { name } of leftovers) {
    try {
      await octokit.rest.repos.delete({ owner: org, repo: name });
      deleted.push(name);
    } catch (error) {
      // 404: another run that started at the same time deleted it first. Anything else can wait for the next run
      if (!isRequestError(error, 404)) {
        console.warn(`Could not delete ${org}/${name}: ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  return deleted;
}
