import { createOctokit, getRetryDelay } from '@/tests/e2e/harness/octokit';
import { RequestError } from '@octokit/request-error';
import { describe, expect, it, vi } from 'vitest';

const requestError = (status: number, message = 'failed', headers: Record<string, string> = {}) =>
  new RequestError(message, status, {
    request: { method: 'GET', url: 'https://api.github.com/', headers: {} },
    response: { status, url: 'https://api.github.com/', headers, data: {} },
  });

describe('e2e/harness/octokit', () => {
  describe('getRetryDelay()', () => {
    it('should wait as long as GitHub asks', () => {
      expect(getRetryDelay(requestError(403, 'slow down', { 'retry-after': '7' }), false, 1)).toBe(7_000);
      expect(getRetryDelay(requestError(429, 'slow down', { 'retry-after': '7' }), false, 1)).toBe(7_000);
    });

    it('should wait a growing number of minutes when GitHub does not say how long', () => {
      const error = requestError(403, 'You have exceeded a secondary rate limit.');

      expect(getRetryDelay(error, false, 1)).toBe(60_000);
      expect(getRetryDelay(error, false, 2)).toBe(120_000);
    });

    it('should give up when GitHub asks for a longer wait than a scenario has', () => {
      expect(getRetryDelay(requestError(403, 'slow down', { 'retry-after': '3600' }), false, 1)).toBeUndefined();
    });

    it('should retry server errors of reads only', () => {
      expect(getRetryDelay(requestError(502), true, 1)).toBe(2_000);
      expect(getRetryDelay(requestError(502), false, 1)).toBeUndefined();
    });

    it('should retry a pull request that GitHub refuses because it still sees the old main branch', () => {
      const error = requestError(422, 'Validation Failed: The feat-key branch has no history in common with main');

      expect(getRetryDelay(error, false, 1)).toBe(5_000);
      expect(getRetryDelay(error, false, 3)).toBe(15_000);
      expect(getRetryDelay(requestError(422, 'Validation Failed'), false, 1)).toBeUndefined();
    });

    it('should not retry other errors, nor forever', () => {
      expect(getRetryDelay(requestError(403, 'Resource not accessible by integration'), false, 1)).toBeUndefined();
      expect(getRetryDelay(requestError(404), true, 1)).toBeUndefined();
      expect(getRetryDelay(new Error('offline'), true, 1)).toBeUndefined();
      expect(getRetryDelay(requestError(502), true, 4)).toBeUndefined();
    });
  });

  describe('createOctokit()', () => {
    it('should send a request again after the wait', async () => {
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(
          new Response('{"message":"slow down"}', {
            status: 429,
            headers: { 'content-type': 'application/json', 'retry-after': '3' },
          }),
        )
        .mockResolvedValueOnce(
          new Response('{"id":1}', { status: 201, headers: { 'content-type': 'application/json' } }),
        );
      const wait = vi.fn(async () => {});
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const { data } = await createOctokit('token', wait).rest.repos.createInOrg({
        org: 'sandbox',
        name: 'repo',
        request: { fetch },
      });

      expect(data).toEqual({ id: 1 });
      expect(wait).toHaveBeenCalledExactlyOnceWith(3_000);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('slow down'));
      warn.mockRestore();
    });
  });
});
