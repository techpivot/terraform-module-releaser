import { setTimeout as sleep } from 'node:timers/promises';
import { E2E_USER_AGENT, pinApiVersion } from '@/tests/e2e/harness/app-token';
import type { OctokitRestApi } from '@/types';
import { Octokit } from '@octokit/core';
import { paginateRest } from '@octokit/plugin-paginate-rest';
import { restEndpointMethods } from '@octokit/plugin-rest-endpoint-methods';
import { RequestError } from '@octokit/request-error';

/** How many times a request is sent before its error counts. */
const MAX_ATTEMPTS = 4;

/** The longest wait that still leaves a scenario time to finish; beyond it, GitHub's error is more use than a timeout. */
const MAX_DELAY_MS = 5 * 60_000;

/**
 * Says whether a failed request is worth sending again, and when.
 *
 * Scenarios run in parallel with one token, and runs of other pull requests share its limits, so together they can reach
 * GitHub's secondary rate limits (80 requests a minute that create content, and 500 an hour). GitHub then says how long
 * to wait, or leaves it at "at least one minute". Server errors are only retried for reads: a write may have gone
 * through before the error.
 *
 * Scenarios replace the main branch of a new repository. GitHub can still see the old one for some seconds, and then
 * refuses a pull request because its branch "has no history in common with main".
 *
 * @param error - What the request threw
 * @param isRead - Whether the request only reads
 * @param attempt - How many times the request has been sent
 * @returns Milliseconds to wait before the next attempt, or `undefined` when the error is final
 */
export function getRetryDelay(error: unknown, isRead: boolean, attempt: number): number | undefined {
  if (!(error instanceof RequestError) || attempt >= MAX_ATTEMPTS) {
    return undefined;
  }

  const retryAfter = Number(error.response?.headers['retry-after'] ?? 0);
  if (
    error.status === 429 ||
    (error.status === 403 && (retryAfter > 0 || /secondary rate limit/i.test(error.message)))
  ) {
    const delay = retryAfter > 0 ? retryAfter * 1_000 : 60_000 * 2 ** (attempt - 1);
    return delay <= MAX_DELAY_MS ? delay : undefined;
  }

  if (error.status === 422 && error.message.includes('has no history in common with')) {
    return 5_000 * attempt;
  }

  return isRead && error.status >= 500 ? 2_000 * attempt : undefined;
}

/**
 * Creates the GitHub client of the harness.
 *
 * @param token - The App's installation token
 * @param wait - Waits before a retry; tests replace it
 * @returns The client
 */
export function createOctokit(
  token: string,
  wait: (milliseconds: number) => Promise<unknown> = (milliseconds) => sleep(milliseconds),
): OctokitRestApi {
  const RestOctokit = Octokit.plugin(restEndpointMethods, paginateRest);
  const octokit = new RestOctokit({ auth: token, userAgent: E2E_USER_AGENT });
  pinApiVersion(octokit);

  octokit.hook.wrap('request', async (request, options) => {
    // GraphQL sends queries as POST too, and the harness makes no mutations
    const isRead = options.method === 'GET' || options.url.endsWith('/graphql');
    for (let attempt = 1; ; attempt++) {
      try {
        return await request(options);
      } catch (error) {
        const delay = getRetryDelay(error, isRead, attempt);
        if (delay === undefined) {
          throw error;
        }

        console.warn(
          `${options.method} ${options.url}: ${error instanceof Error ? error.message : error}. Trying again in ${delay / 1_000}s`,
        );
        await wait(delay);
      }
    }
  });

  return octokit;
}
