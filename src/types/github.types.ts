import type { Octokit } from '@octokit/core';
import type { PaginateInterface } from '@octokit/plugin-paginate-rest';
import type { Api } from '@octokit/plugin-rest-endpoint-methods';

/**
 * GitHub API and repository related types
 */

/**
 * Custom type that extends Octokit with pagination support and GraphQL access.
 *
 * The `graphql` method is provided by the base `@octokit/core` client and is required for
 * operations that the REST API does not expose (e.g. minimizing/collapsing a comment via the
 * `minimizeComment` mutation).
 */
export type OctokitRestApi = Api & { paginate: PaginateInterface; graphql: Octokit['graphql'] };

/**
 * GitHub tag information
 */
export interface GitHubTag {
  /**
   * The tag name. E.g. `modules/aws/vpc/v1.0.0`
   */
  name: string;

  /**
   * The commit SHA that this tag points to
   */
  commitSHA: string;
}

/**
 * GitHub release information
 */
export interface GitHubRelease {
  /**
   * The release ID
   */
  id: number;

  /**
   * The title of the release.
   */
  title: string;

  /**
   * The body content of the release.
   */
  body: string;

  /**
   * The tag name associated with this release. E.g. `modules/aws/vpc/v1.0.0`
   */
  tagName: string;
}

/**
 * Details about a specific commit. Used by pull request to list commits and then we aggregate files associated
 * with that commit to ultimately determine which files are changed in the pull request.
 */
export interface CommitDetails {
  /**
   * The commit message.
   */
  message: string;

  /**
   * The SHA-1 hash of the commit.
   */
  sha: string;

  /**
   * An array of relative file paths associated with the commit. Important Note: Files are relative
   */
  files: string[];
}

/**
 * Interface representing the repository structure of a GitHub repo in the form of the owner and name.
 */
export interface Repo {
  /**
   * The owner of the repository, typically a GitHub user or an organization.
   */
  owner: string;

  /**
   * The name of the repository.
   */
  repo: string;
}

/**
 * The parts of a `pull_request` webhook event payload that this action reads.
 *
 * GitHub sends far more than this. Only the fields that are used are declared, and
 * `isPullRequestEventPayload()` in `src/context.ts` checks exactly these at runtime, so nothing here is
 * typed without also being validated. The shapes follow GitHub's OpenAPI description of the event
 * (`@octokit/openapi-webhooks-types`), which publishes one schema per action.
 *
 * @see https://docs.github.com/en/webhooks/webhook-events-and-payloads#pull_request
 */
export interface PullRequestEventPayload {
  /**
   * The activity that triggered the event, such as `opened`, `synchronize`, `edited` or `closed`.
   */
  action: string;

  /**
   * The pull request the event is about.
   */
  pull_request: {
    /**
     * The pull request number, unique within its repository.
     */
    number: number;

    /**
     * The pull request title.
     */
    title: string;

    /**
     * The pull request description, or `null` when it has none.
     */
    body: string | null;

    /**
     * The branch the pull request targets.
     */
    base: {
      /**
       * The branch name. E.g. `main`
       */
      ref: string;
    };

    /**
     * Whether the pull request has been merged. GitHub declares this as a boolean for most actions but as
     * optional and nullable for `synchronize`, so anything other than `true` means "not merged".
     */
    merged?: boolean | null;

    /**
     * The merge commit, or `null` until GitHub has computed one. A payload without the field is treated
     * the same as `null`.
     */
    merge_commit_sha?: string | null;
  };

  /**
   * The repository the pull request belongs to.
   */
  repository: {
    /**
     * The repository as `owner/name`. E.g. `techpivot/terraform-module-releaser`
     */
    full_name: string;
  };
}
