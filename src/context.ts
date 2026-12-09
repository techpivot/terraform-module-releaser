import * as fs from 'node:fs';
import { config } from '@/config';
import type { Context, PullRequestEventPayload } from '@/types';
import { endGroup, info, startGroup } from '@actions/core';
import { Octokit } from '@octokit/core';
import { paginateRest } from '@octokit/plugin-paginate-rest';
import { restEndpointMethods } from '@octokit/plugin-rest-endpoint-methods';
import { homepage, version } from '../package.json';

// The context object will be initialized lazily
let contextInstance: Context | null = null;

/**
 * Retrieves a required environment variable.
 * This function checks if the environment variable exists and is a valid string.
 * If it is missing or invalid, an error is thrown to halt the workflow execution.
 *
 * @param {string} name - The name of the environment variable to retrieve.
 * @returns {string} The value of the environment variable.
 * @throws {Error} If the environment variable is missing or invalid.
 */
function getRequiredEnvironmentVar(name: string): string {
  const value = process.env[name];
  if (!value || typeof value !== 'string') {
    throw new Error(
      `The ${name} environment variable is missing or invalid. This variable should be automatically set by GitHub for each workflow run. If this variable is missing or not correctly set, it indicates a serious issue with the GitHub Actions environment, potentially affecting the execution of subsequent steps in the workflow. Please review the workflow setup or consult the documentation for proper configuration.`,
    );
  }

  return value;
}

/**
 * Narrows a value to a non-null object so that its properties can be inspected. `typeof null` is also
 * `'object'`, which is why the null check cannot be left out.
 *
 * @param {unknown} value - The value to check.
 * @returns {boolean} True when the value is an object other than `null`.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Checks an optional payload field: absent or `null` is acceptable, any other value has to pass the check.
 *
 * @param {unknown} value - The field value.
 * @param {(value: unknown) => boolean} hasExpectedType - The check to apply when a value is present.
 * @returns {boolean} True when the field is absent, `null`, or of the expected type.
 */
function isAbsentOr(value: unknown, hasExpectedType: (value: unknown) => boolean): boolean {
  return value === undefined || value === null || hasExpectedType(value);
}

/**
 * Type guard for the `pull_request` event payload.
 *
 * `GITHUB_EVENT_NAME` already says the payload is a pull request event, but the file is still runtime
 * data. This checks every field the action reads, and only those, so a payload that passes can be used
 * without casts and a payload that fails is rejected before any part of it is used.
 *
 * @param {unknown} payload - The parsed contents of the file at `GITHUB_EVENT_PATH`.
 * @returns {boolean} True when the payload has the shape of {@link PullRequestEventPayload}.
 */
function isPullRequestEventPayload(payload: unknown): payload is PullRequestEventPayload {
  if (!isRecord(payload)) {
    return false;
  }

  const { action, pull_request: pullRequest, repository } = payload;
  if (!isRecord(pullRequest) || !isRecord(repository)) {
    return false;
  }

  const { number: prNumber, title, body, base, merged, merge_commit_sha: mergeCommitSha } = pullRequest;

  return (
    typeof action === 'string' &&
    typeof prNumber === 'number' &&
    typeof title === 'string' &&
    (body === null || typeof body === 'string') &&
    isRecord(base) &&
    typeof base.ref === 'string' &&
    isAbsentOr(merged, (value) => typeof value === 'boolean') &&
    isAbsentOr(mergeCommitSha, (value) => typeof value === 'string') &&
    typeof repository.full_name === 'string'
  );
}

/**
 * Clears the cached context instance during testing.
 *
 * This utility function is specifically designed for testing scenarios where
 * multiple different configurations need to be tested. It resets the singleton
 * instance to null, allowing the next context initialization to start fresh with
 * new mocked values.
 *
 * @remarks
 * - This function only works when NODE_ENV is set to 'test'
 * - It is intended for testing purposes only and should not be used in production code
 * - Typically used in beforeEach() test setup or before testing different context variations
 *
 * @throws {Error} Will not clear config if NODE_ENV !== 'test'
 */
export function clearContextForTesting(): void {
  if (process.env.NODE_ENV === 'test') {
    contextInstance = null;
  }
}

/**
 * Lazily initializes the context object that contains details about the pull request and repository.
 * The context is only created once and reused for subsequent calls.
 *
 * If the action is not run in the context of a pull request, an error will be thrown.
 *
 * @function initializeContext
 * @returns {Context} The context object containing GitHub client and pull request information.
 * @throws {Error} If this workflow is not running in the context of a pull request.
 */
function initializeContext(): Context {
  if (contextInstance) {
    return contextInstance;
  }

  try {
    startGroup('Initializing Context');

    // Get required environment variables
    const eventName = getRequiredEnvironmentVar('GITHUB_EVENT_NAME');
    const serverUrl = getRequiredEnvironmentVar('GITHUB_SERVER_URL'); // https://github.techpivot.com | https://github.com
    const apiUrl = process.env.GITHUB_API_URL ?? 'https://api.github.com'; // https://github.techpivot.com/api/v3 | https://api.github.com
    const repository = getRequiredEnvironmentVar('GITHUB_REPOSITORY');
    const eventPath = getRequiredEnvironmentVar('GITHUB_EVENT_PATH');
    const workspaceDir = getRequiredEnvironmentVar('GITHUB_WORKSPACE');

    const [owner, repo] = repository.split('/');

    if (eventName !== 'pull_request') {
      throw new Error(
        'This workflow is not running in the context of a pull request. Ensure this workflow is triggered by a pull request event.',
      );
    }

    if (!fs.existsSync(eventPath)) {
      throw new Error(`Specified GITHUB_EVENT_PATH ${eventPath} does not exist`);
    }

    const payload: unknown = JSON.parse(fs.readFileSync(eventPath, { encoding: 'utf8' }));

    // The event name says this is a pull request event. Verify the fields that are read before using them.
    if (!isPullRequestEventPayload(payload)) {
      throw new Error('Event payload did not match expected pull_request event payload');
    }

    // Extend Octokit with REST API methods and pagination support using the plugins
    const OctokitRestApi = Octokit.plugin(restEndpointMethods, paginateRest);

    contextInstance = {
      repo: { owner, repo },
      repoUrl: `${serverUrl}/${owner}/${repo}`,
      octokit: new OctokitRestApi({
        baseUrl: apiUrl,
        auth: `Bearer ${config.githubToken}`,
        userAgent: `[octokit] terraform-module-releaser/${version} (${homepage})`,
      }),
      prNumber: payload.pull_request.number,
      prTitle: payload.pull_request.title.trim(),
      prBody: payload.pull_request.body ?? '',
      issueNumber: payload.pull_request.number,
      workspaceDir,
      baseRef: payload.pull_request.base.ref,
      mergeCommitSha: payload.pull_request.merge_commit_sha ?? null,
      isPrMergeEvent: payload.action === 'closed' && payload.pull_request.merged === true,
    };

    const truncatedBody =
      contextInstance.prBody?.length > 60 ? `${contextInstance.prBody.slice(0, 57)}...` : contextInstance.prBody;

    info(`Event Name: ${eventName}`);
    info(`GitHub Server URL: ${serverUrl}`);
    info(`GitHub API URL: ${apiUrl}`);
    info(`Repository: ${contextInstance.repo.owner}/${contextInstance.repo.repo}`);
    info(`Repository URL: ${contextInstance.repoUrl}`);
    info(`Pull Request Number: ${contextInstance.prNumber}`);
    info(`Pull Request Title: ${contextInstance.prTitle}`);
    info(`Pull Request Body: ${truncatedBody}`);
    info(`Issue Number: ${contextInstance.issueNumber}`);
    info(`Workspace Directory: ${contextInstance.workspaceDir}`);
    info(`Base Ref: ${contextInstance.baseRef}`);
    info(`Merge Commit SHA: ${contextInstance.mergeCommitSha ?? '(none)'}`);
    info(`Is Pull Request Merge Event: ${contextInstance.isPrMergeEvent}`);

    return contextInstance;
  } finally {
    endGroup();
  }
}

// Create a getter for the context that initializes on first use
export const getContext = (): Context => {
  return initializeContext();
};

// For backward compatibility and existing usage
export const context: Context = new Proxy({} as Context, {
  get(_target, prop) {
    return getContext()[prop as keyof Context];
  },
});
