import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { type PublishedAction, publishAction } from '@/tests/e2e/harness/action-repo';
import {
  createInstallationToken,
  DEFAULT_SANDBOX_ORG,
  readAppCredentials,
  readEnv,
} from '@/tests/e2e/harness/app-token';
import { buildBundle } from '@/tests/e2e/harness/bundle';
import { createOctokit } from '@/tests/e2e/harness/octokit';
import { deleteLeftoverRepositories } from '@/tests/e2e/harness/repository';
import type { TestProject } from 'vitest/node';

/** What the global setup hands every scenario, through `inject('e2e')`. */
export interface E2EContext {
  /** Organization that holds the throwaway repositories. */
  org: string;
  /** Installation token of the GitHub App on that organization, valid for an hour. */
  token: string;
  /** What a workflow's `uses:` names to run the action under test. */
  actionRef: string;
  /** Keep every repository instead of deleting it, to look into it after the run. */
  keepRepos: boolean;
}

declare module 'vitest' {
  export interface ProvidedContext {
    e2e: E2EContext;
  }
}

/**
 * Prepares the end-to-end run once, before any scenario starts.
 *
 * - Builds the action from this checkout, unless `E2E_BUNDLE_DIR` names a bundle to test instead
 * - Exchanges the App credentials for an installation token, then removes the key from the environment, which the test
 *   workers start with: scenarios need only the token
 * - Deletes the throwaway repositories that canceled runs left behind days ago
 * - Publishes the action as a repository of its own, which the workflow of every scenario uses
 *
 * @param project - The Vitest project, which carries the context to the scenarios
 * @returns The teardown, which deletes the action's repository unless `E2E_KEEP_REPOS` keeps every repository
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const env = process.env;
  const credentials = readAppCredentials(env);
  Reflect.deleteProperty(env, 'E2E_APP_PRIVATE_KEY');
  Reflect.deleteProperty(env, 'E2E_APP_PRIVATE_KEY_FILE');

  const org = readEnv(env, 'E2E_ORG') ?? DEFAULT_SANDBOX_ORG;
  const keepRepos = readEnv(env, 'E2E_KEEP_REPOS') === 'true';
  const token = await createInstallationToken(credentials, org);
  const octokit = createOctokit(token);

  const leftovers = await deleteLeftoverRepositories(octokit, org);
  if (leftovers.length > 0) {
    console.info(`Deleted what earlier runs left behind: ${leftovers.join(', ')}`);
  }

  const bundleDirFromEnv = readEnv(env, 'E2E_BUNDLE_DIR');
  const bundleDir = bundleDirFromEnv === undefined ? buildBundle(project.config.root) : resolve(bundleDirFromEnv);
  let action: PublishedAction;
  try {
    action = await publishAction(octokit, org, bundleDir);
  } finally {
    if (bundleDirFromEnv === undefined) {
      rmSync(bundleDir, { recursive: true, force: true });
    }
  }
  console.info(
    bundleDirFromEnv === undefined
      ? 'Testing the action built from this checkout'
      : `Testing the bundle in ${bundleDir}`,
  );

  project.provide('e2e', { org, token, actionRef: action.ref, keepRepos });

  return async () => {
    if (keepRepos) {
      console.info(`${action.repository.url} kept for the repositories that use it`);
    } else {
      await action.repository.delete();
    }
  };
}
