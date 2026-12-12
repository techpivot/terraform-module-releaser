import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import {
  hasMarkerLine,
  parseReleaseComment,
  parseReleasePlan,
  type ReleasePlanEntry,
} from '@/tests/e2e/harness/comments';
import { acquireWikiRepository, type Lease, releaseWikiRepository } from '@/tests/e2e/harness/lease';
import { createOctokit } from '@/tests/e2e/harness/octokit';
import { type ActionOutputs, parseErrors, parseOutputs } from '@/tests/e2e/harness/outputs';
import {
  createThrowawayRepository,
  DEFAULT_BRANCH,
  type FileChanges,
  isRequestError,
  Repository,
} from '@/tests/e2e/harness/repository';
import {
  type PullRequestAction,
  renderRunName,
  renderWorkflow,
  WORKFLOW_PATH,
  type WorkflowOptions,
} from '@/tests/e2e/harness/workflow';
import type { OctokitRestApi } from '@/types';
import { PR_RELEASE_COMMENT_MARKER, PR_SUMMARY_MARKER } from '@/utils/constants';
import type { RestEndpointMethodTypes } from '@octokit/plugin-rest-endpoint-methods';
import { inject, it } from 'vitest';

const execFileAsync = promisify(execFile);

/** How often to check on something GitHub does in the background. */
const POLL_INTERVAL_MS = 3_000;

/** How long a workflow run may take to start and finish. The workflow's own job timeout is ten minutes. */
const RUN_TIMEOUT_MS = 12 * 60_000;

/** How many times to try a merge while GitHub works out whether the pull request can merge. */
const MERGE_ATTEMPTS = 5;

/** How many times to try reading a job log, which GitHub may serve only a moment after the run has completed. */
const LOG_ATTEMPTS = 5;

/** The comments of a pull request, through GraphQL because REST does not say whether a comment is minimized. */
const COMMENTS_QUERY = `
  query ($owner: String!, $repo: String!, $number: Int!) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        comments(first: 100) {
          nodes {
            body
            isMinimized
          }
        }
      }
    }
  }
`;

type WorkflowRun =
  RestEndpointMethodTypes['actions']['listWorkflowRunsForRepo']['response']['data']['workflow_runs'][0];

/** A comment on a pull request. */
export interface PullRequestComment {
  body: string;
  isMinimized: boolean;
}

/** A pull request, as of the last change the harness made to it. */
export interface PullRequest {
  number: number;
  title: string;
  branch: string;
  /** The head commit, which the workflow names each run after (see renderRunName()). */
  headSha: string;
}

/** A release, reduced to what the action decides. */
export interface Release {
  name: string | null;
  body: string;
  prerelease: boolean;
}

/** The wiki of a repository. */
export interface Wiki {
  /** Content of every file, by file name. */
  files: Record<string, string>;
  /** Subject of the latest commit. */
  lastCommit: string;
}

/** What the repository of a scenario starts with. */
export interface SandboxRepoOptions extends WorkflowOptions {
  /** Short kebab-case label of the scenario, used in the repository name. */
  slug: string;
  /** Files of the first commit, next to the workflow, by path. */
  files: Record<string, string>;
  /** Tags that exist before the first pull request, all on the first commit. */
  tags?: string[];
  /** Use a repository that has a wiki. There are only a few, so set this only to check what ends up in the wiki. */
  wiki?: boolean;
}

/**
 * Records a link or a fact of a scenario, such as its repository. Vitest shows it under the test when the test fails,
 * and the GitHub Actions reporter turns it into an annotation. Unlike console output, it stays with its own test when
 * scenarios run concurrently.
 */
export type ScenarioNote = (message: string, type: string) => Promise<unknown>;

/** Options of {@link SandboxRepo.openPullRequest}. */
export interface OpenPullRequestOptions {
  /** Name of the new branch. */
  branch: string;
  title: string;
  /** Commit message; the title when left out. The action reads it to pick the release type. */
  message?: string;
  changes: FileChanges;
}

/**
 * The repository of a scenario, which runs the action under test.
 *
 * Everything happens through the GitHub API with the App's installation token: commits, pull requests, and merges by
 * the harness; comments, tags, and releases by the action, in workflow runs that the harness waits for.
 */
export class SandboxRepo extends Repository {
  private constructor(
    octokit: OctokitRestApi,
    owner: string,
    name: string,
    private readonly note: ScenarioNote,
    private readonly lease?: Lease,
  ) {
    super(octokit, owner, name);
  }

  /** Where a GitHub-hosted runner checks the repository out; the action's outputs hold full paths. */
  get workspace(): string {
    return `/home/runner/work/${this.name}/${this.name}`;
  }

  /**
   * Sets up the repository of a scenario: a new one, or one of those that have a wiki. Its main branch holds the
   * workflow and the scenario's files, nothing else.
   *
   * @param options - What the repository starts with
   * @param note - Records the repository and its workflow runs for the test's report
   * @param onAcquired - Receives the repository before it is set up, so that it can be disposed of if that fails
   * @returns The repository
   * @throws {Error} When the repository cannot be created or set up
   */
  static async create(
    { slug, files, inputs, permissions, tags = [], wiki = false }: SandboxRepoOptions,
    note: ScenarioNote,
    onAcquired: (repo: SandboxRepo) => void,
  ): Promise<SandboxRepo> {
    const { org, token, actionRef } = inject('e2e');
    const octokit = createOctokit(token);

    const lease = wiki ? await acquireWikiRepository(octokit, org) : undefined;
    const name = lease?.repo ?? (await createThrowawayRepository(octokit, org, slug));
    const repo = new SandboxRepo(octokit, org, name, note, lease);
    onAcquired(repo);

    try {
      await note(repo.url, 'repository');
      if (wiki) {
        await repo.reset();
      } else {
        await repo.waitForBranch(DEFAULT_BRANCH);
      }

      const sha = await repo.replaceFiles('chore: set up end-to-end test', {
        [WORKFLOW_PATH]: renderWorkflow(actionRef, { inputs, permissions }),
        ...files,
      });
      for (const tag of tags) {
        await octokit.rest.git.createRef({ ...repo.target, ref: `refs/tags/${tag}`, sha });
      }
    } catch (error) {
      throw new Error(`Could not set up ${repo.url}`, { cause: error });
    }

    return repo;
  }

  /**
   * Cancels the workflow runs that an earlier scenario did not wait for, and waits until they have stopped. They would
   * add their tags and releases to those of the next scenario.
   *
   * @throws {Error} When a run does not stop in time
   */
  private async stopRuns(): Promise<void> {
    const deadline = Date.now() + 2 * 60_000;

    for (;;) {
      const { data } = await this.octokit.rest.actions.listWorkflowRunsForRepo({ ...this.target, per_page: 100 });
      const active = data.workflow_runs.filter((run) => run.status !== 'completed');
      if (active.length === 0) {
        return;
      }
      if (Date.now() > deadline) {
        throw new Error(`Still running: ${active.map((run) => run.html_url).join(', ')}`);
      }

      for (const run of active) {
        try {
          await this.octokit.rest.actions.cancelWorkflowRun({ ...this.target, run_id: run.id });
        } catch (error) {
          // 409: it has completed, or is already being canceled
          if (!isRequestError(error, 409)) {
            throw error;
          }
        }
      }
      await sleep(POLL_INTERVAL_MS);
    }
  }

  /** Removes what an earlier scenario left in a leased repository: its runs, releases, tags, and branches. */
  private async reset(): Promise<void> {
    const { octokit, target } = this;

    await this.stopRuns();
    for (const { id } of await octokit.paginate(octokit.rest.repos.listReleases, { ...target, per_page: 100 })) {
      await octokit.rest.repos.deleteRelease({ ...target, release_id: id });
    }
    for (const { name } of await octokit.paginate(octokit.rest.repos.listTags, { ...target, per_page: 100 })) {
      await octokit.rest.git.deleteRef({ ...target, ref: `tags/${name}` });
    }
    for (const { name } of await octokit.paginate(octokit.rest.repos.listBranches, { ...target, per_page: 100 })) {
      if (name !== DEFAULT_BRANCH) {
        // Closes the branch's pull request as well, which starts one more run
        await octokit.rest.git.deleteRef({ ...target, ref: `heads/${name}` });
      }
    }
  }

  /**
   * Commits file changes to a new branch, and opens a pull request from it into main.
   *
   * @param options - The branch, title, commit message, and file changes
   * @returns The pull request
   */
  async openPullRequest({ branch, title, message = title, changes }: OpenPullRequestOptions): Promise<PullRequest> {
    const headSha = await this.commit(branch, message, changes);
    const { data } = await this.octokit.rest.pulls.create({
      ...this.target,
      head: branch,
      base: DEFAULT_BRANCH,
      title,
    });

    return { number: data.number, title, branch, headSha };
  }

  /**
   * Pushes a commit to the branch of a pull request, which GitHub reports as a `synchronize` event.
   *
   * @param pullRequest - The pull request
   * @param message - The commit message
   * @param changes - The file changes
   * @returns The pull request with its new head commit
   */
  async pushCommit(pullRequest: PullRequest, message: string, changes: FileChanges): Promise<PullRequest> {
    return { ...pullRequest, headSha: await this.commit(pullRequest.branch, message, changes) };
  }

  /**
   * Closes a pull request without merging it.
   *
   * @param pullRequest - The pull request
   */
  async close(pullRequest: PullRequest): Promise<void> {
    await this.octokit.rest.pulls.update({ ...this.target, pull_number: pullRequest.number, state: 'closed' });
  }

  /**
   * Reopens a closed pull request.
   *
   * @param pullRequest - The pull request
   */
  async reopen(pullRequest: PullRequest): Promise<void> {
    await this.octokit.rest.pulls.update({ ...this.target, pull_number: pullRequest.number, state: 'open' });
  }

  /**
   * Squash-merges a pull request, the merge method most repositories that use the action allow.
   *
   * @param pullRequest - The pull request
   * @throws {Error} When GitHub refuses the merge
   */
  async merge(pullRequest: PullRequest): Promise<void> {
    for (let attempt = 1; attempt <= MERGE_ATTEMPTS; attempt++) {
      try {
        await this.octokit.rest.pulls.merge({
          ...this.target,
          pull_number: pullRequest.number,
          sha: pullRequest.headSha,
          merge_method: 'squash',
        });
        return;
      } catch (error) {
        // 405 while GitHub is still working out whether the pull request can merge
        if (!isRequestError(error, 405) || attempt === MERGE_ATTEMPTS) {
          throw error;
        }

        await sleep(POLL_INTERVAL_MS);
      }
    }
  }

  /**
   * Waits for a workflow run of a pull request event to complete.
   *
   * @param pullRequest - The pull request, as of the event
   * @param action - The event activity
   * @param attempt - Which attempt of the run to wait for: 1 is the first, 2 the first re-run
   * @returns The completed run
   * @throws {Error} When the run does not start and finish in time
   */
  private async waitForAttempt(
    pullRequest: PullRequest,
    action: PullRequestAction,
    attempt: number,
  ): Promise<WorkflowRun> {
    const title = renderRunName(action, pullRequest.number, pullRequest.headSha);
    const deadline = Date.now() + RUN_TIMEOUT_MS;

    for (;;) {
      const { data } = await this.octokit.rest.actions.listWorkflowRunsForRepo({
        ...this.target,
        event: 'pull_request',
        per_page: 100,
      });
      const run = data.workflow_runs.find((candidate) => candidate.display_title === title);
      if (run?.status === 'completed' && (run.run_attempt ?? 1) >= attempt) {
        return run;
      }

      if (Date.now() > deadline) {
        throw new Error(
          `Gave up waiting for the ${action} run of ${this.url}/pull/${pullRequest.number}: ${run?.html_url ?? 'it never started'}`,
        );
      }
      await sleep(POLL_INTERVAL_MS);
    }
  }

  /**
   * Waits for a workflow run of a pull request event to end the way the scenario expects.
   *
   * @param pullRequest - The pull request, as of the event
   * @param action - The event activity
   * @param conclusion - How the run must end
   * @param attempt - Which attempt of the run to wait for
   * @returns The log of the run's only job
   * @throws {Error} When the run ends in any other way, or does not start and finish in time
   */
  private async waitForConclusion(
    pullRequest: PullRequest,
    action: PullRequestAction,
    conclusion: 'success' | 'failure',
    attempt = 1,
  ): Promise<string> {
    const run = await this.waitForAttempt(pullRequest, action, attempt);
    const seconds = Math.round((Date.parse(run.updated_at) - Date.parse(run.run_started_at ?? run.created_at)) / 1000);
    const label = `${action} #${pullRequest.number}${attempt > 1 ? `, attempt ${attempt}` : ''}`;
    await this.note(`${label}: ${run.conclusion} after ${seconds}s, ${run.html_url}`, 'workflow run');
    if (run.conclusion !== conclusion) {
      throw new Error(`The run for ${label} ended with ${run.conclusion}, not ${conclusion}: ${run.html_url}`);
    }

    return this.getLog(run);
  }

  /**
   * Returns the log of a completed run's only job.
   *
   * @param run - The run
   * @returns The log
   * @throws {Error} When the log cannot be read
   */
  private async getLog(run: WorkflowRun): Promise<string> {
    const { data } = await this.octokit.rest.actions.listJobsForWorkflowRun({ ...this.target, run_id: run.id });
    const [job] = data.jobs;
    if (job === undefined) {
      throw new Error(`No job in ${run.html_url}`);
    }

    for (let attempt = 1; ; attempt++) {
      try {
        const { data: log } = await this.octokit.rest.actions.downloadJobLogsForWorkflowRun({
          ...this.target,
          job_id: job.id,
        });
        return String(log);
      } catch (error) {
        // 404 while GitHub is still storing the log
        if (!isRequestError(error, 404) || attempt === LOG_ATTEMPTS) {
          throw error;
        }

        await sleep(POLL_INTERVAL_MS);
      }
    }
  }

  /**
   * Waits for the workflow run of a pull request event, and fails unless the run succeeds.
   *
   * @param pullRequest - The pull request, as of the event
   * @param action - The event activity
   * @returns The outputs of the action in that run
   * @throws {Error} When the run does not succeed, or does not start and finish in time
   */
  async waitForRun(pullRequest: PullRequest, action: PullRequestAction): Promise<ActionOutputs> {
    return parseOutputs(await this.waitForConclusion(pullRequest, action, 'success'));
  }

  /**
   * Waits for the workflow run of a pull request event that the action is expected to fail.
   *
   * @param pullRequest - The pull request, as of the event
   * @param action - The event activity
   * @returns The error messages in the job log
   * @throws {Error} When the run does not fail, or does not start and finish in time
   */
  async waitForFailedRun(pullRequest: PullRequest, action: PullRequestAction): Promise<string[]> {
    return parseErrors(await this.waitForConclusion(pullRequest, action, 'failure'));
  }

  /**
   * Re-runs the completed workflow run of a pull request event, the way "Re-run all jobs" does: with the commit and the
   * event of the first attempt.
   *
   * @param pullRequest - The pull request, as of the event
   * @param action - The event activity
   * @returns The outputs of the action in the new attempt
   * @throws {Error} When the new attempt does not succeed, or does not start and finish in time
   */
  async rerun(pullRequest: PullRequest, action: PullRequestAction): Promise<ActionOutputs> {
    const run = await this.waitForAttempt(pullRequest, action, 1);
    await this.octokit.rest.actions.reRunWorkflow({ ...this.target, run_id: run.id });

    return parseOutputs(await this.waitForConclusion(pullRequest, action, 'success', (run.run_attempt ?? 1) + 1));
  }

  /**
   * Returns the comment on a pull request that carries one of the action's markers. The action keeps it to one, however
   * often it runs.
   *
   * @param pullRequest - The pull request
   * @param marker - The marker
   * @returns The comment
   * @throws {Error} When there is no such comment, or more than one
   */
  private async getComment(pullRequest: PullRequest, marker: string): Promise<PullRequestComment> {
    const { repository } = await this.octokit.graphql<{
      repository: { pullRequest: { comments: { nodes: PullRequestComment[] } } };
    }>(COMMENTS_QUERY, { ...this.target, number: pullRequest.number });
    const comments = repository.pullRequest.comments.nodes.filter(({ body }) => hasMarkerLine(body, marker));
    if (comments.length !== 1) {
      throw new Error(
        `Expected 1 comment with ${marker} on ${this.url}/pull/${pullRequest.number}, found ${comments.length}`,
      );
    }

    return comments[0];
  }

  /**
   * Returns the action's release plan comment on a pull request.
   *
   * @param pullRequest - The pull request
   * @returns The comment
   * @throws {Error} When there is none, or more than one
   */
  async getReleasePlanComment(pullRequest: PullRequest): Promise<PullRequestComment> {
    return this.getComment(pullRequest, PR_SUMMARY_MARKER);
  }

  /**
   * Returns the release plan in the action's comment on a pull request.
   *
   * @param pullRequest - The pull request
   * @returns The rows of the plan
   */
  async getReleasePlan(pullRequest: PullRequest): Promise<ReleasePlanEntry[]> {
    return parseReleasePlan((await this.getReleasePlanComment(pullRequest)).body);
  }

  /**
   * Returns the releases listed in the action's post-release comment on a merged pull request.
   *
   * @param pullRequest - The pull request
   * @returns The release titles
   * @throws {Error} When there is no such comment, or more than one
   */
  async getReleaseComment(pullRequest: PullRequest): Promise<string[]> {
    return parseReleaseComment((await this.getComment(pullRequest, PR_RELEASE_COMMENT_MARKER)).body);
  }

  /**
   * Lists the repository's tags.
   *
   * @returns The tag names, sorted
   */
  async listTags(): Promise<string[]> {
    const tags = await this.octokit.paginate(this.octokit.rest.repos.listTags, { ...this.target, per_page: 100 });

    return tags.map((tag) => tag.name).toSorted((a, b) => a.localeCompare(b));
  }

  /**
   * Returns the commit a tag points to.
   *
   * @param tag - The tag
   * @returns The commit SHA
   */
  async getTagSha(tag: string): Promise<string> {
    const { data } = await this.octokit.rest.git.getRef({ ...this.target, ref: `tags/${tag}` });

    return data.object.sha;
  }

  /**
   * Lists the files Terraform downloads when a module's source names a tag.
   *
   * @param tag - The tag
   * @returns Paths of the files, sorted
   */
  async listTagFiles(tag: string): Promise<string[]> {
    const { data } = await this.octokit.rest.git.getTree({
      ...this.target,
      tree_sha: await this.getTagSha(tag),
      recursive: '1',
    });

    return data.tree.filter((entry) => entry.type === 'blob').map((entry) => entry.path);
  }

  /**
   * Returns the repository's releases.
   *
   * @returns The releases, by tag name
   */
  async getReleases(): Promise<Record<string, Release>> {
    const releases = await this.octokit.paginate(this.octokit.rest.repos.listReleases, {
      ...this.target,
      per_page: 100,
    });

    return Object.fromEntries(
      releases.map(({ tag_name: tag, name, body, prerelease }) => [tag, { name, body: body ?? '', prerelease }]),
    );
  }

  /**
   * Lists the repository's releases.
   *
   * @returns The tag names of the releases, sorted
   */
  async listReleases(): Promise<string[]> {
    return Object.keys(await this.getReleases()).toSorted((a, b) => a.localeCompare(b));
  }

  /**
   * Deletes a release and leaves its tag, as a maintainer can do by accident on GitHub.
   *
   * @param tag - The release's tag
   */
  async deleteRelease(tag: string): Promise<void> {
    const { data: release } = await this.octokit.rest.repos.getReleaseByTag({ ...this.target, tag });
    await this.octokit.rest.repos.deleteRelease({ ...this.target, release_id: release.id });
  }

  /**
   * Reads the repository's wiki, which is a Git repository of its own that the GitHub API does not reach.
   *
   * @returns The wiki's files and latest commit
   */
  async readWiki(): Promise<Wiki> {
    const dir = await mkdtemp(join(tmpdir(), 'tmr-e2e-wiki-'));
    try {
      await execFileAsync('git', ['clone', '--quiet', '--depth=1', `${this.url}.wiki.git`, dir]);
      const { stdout } = await execFileAsync('git', ['-C', dir, 'log', '-1', '--format=%s']);
      const names = (await readdir(dir)).filter((name) => name !== '.git');
      const files = await Promise.all(names.map(async (name) => [name, await readFile(join(dir, name), 'utf8')]));

      return { files: Object.fromEntries(files), lastCommit: stdout.trim() };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /**
   * Ends the scenario's use of the repository: one with a wiki goes back for other scenarios, any other is deleted, or
   * kept for inspection.
   *
   * @param keep - Keep the repository
   */
  async dispose(keep: boolean): Promise<void> {
    if (this.lease !== undefined) {
      await releaseWikiRepository(this.octokit, this.owner, this.lease);
    } else if (keep) {
      console.info(`${this.url} kept for inspection`);
    } else {
      await this.delete();
    }
  }
}

/**
 * Declares an end-to-end scenario: a test with a sandbox repository of its own. The repository is deleted when the test
 * passes, and kept for inspection when it fails or `E2E_KEEP_REPOS` is `true`. One with a wiki is always given back.
 *
 * @param name - Name of the test
 * @param options - What the repository starts with
 * @param body - The scenario
 */
export function scenario(name: string, options: SandboxRepoOptions, body: (repo: SandboxRepo) => Promise<void>): void {
  it(name, async ({ annotate, onTestFinished }) => {
    // Registered first: Vitest ignores it once the test has timed out, which can happen while the repository is set up
    let acquired: SandboxRepo | undefined;
    onTestFinished(async ({ task }) => {
      await acquired?.dispose(task.result?.state === 'fail' || inject('e2e').keepRepos);
    });

    const repo = await SandboxRepo.create(options, annotate, (created) => {
      acquired = created;
    });
    await body(repo);
  });
}
