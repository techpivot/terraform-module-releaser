import { readBundle } from '@/tests/e2e/harness/bundle';
import {
  createThrowawayRepository,
  DEFAULT_BRANCH,
  type FileChanges,
  Repository,
} from '@/tests/e2e/harness/repository';
import type { OctokitRestApi } from '@/types';

/** The action under test, published for the scenarios of one run. */
export interface PublishedAction {
  /** What a workflow's `uses:` names: the repository, pinned to the commit, as the sandbox organization requires. */
  ref: string;
  repository: Repository;
}

/**
 * Publishes the action bundle as a repository of its own, the way users get the action. Every scenario of the run uses
 * it from there, so the bundle is uploaded once, however many scenarios there are.
 *
 * @param octokit - The GitHub client
 * @param org - The sandbox organization
 * @param bundleDir - Directory of the bundle: `action.yml` and `dist/`
 * @returns The published action
 */
export async function publishAction(octokit: OctokitRestApi, org: string, bundleDir: string): Promise<PublishedAction> {
  // Read first: an incomplete bundle must fail before any repository exists
  const files: FileChanges = Object.fromEntries(readBundle(bundleDir).map(({ path, content }) => [path, content]));

  const name = await createThrowawayRepository(octokit, org, 'action');
  const repository = new Repository(octokit, org, name);
  try {
    await repository.waitForBranch(DEFAULT_BRANCH);
    const sha = await repository.commit(DEFAULT_BRANCH, 'build: action under test', files);
    return { ref: `${org}/${name}@${sha}`, repository };
  } catch (error) {
    await repository.delete();
    throw error;
  }
}
