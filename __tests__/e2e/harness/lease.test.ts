import { acquireWikiRepository, releaseWikiRepository, WIKI_REPOSITORIES } from '@/tests/e2e/harness/lease';
import type { OctokitRestApi } from '@/types';
import { RequestError } from '@octokit/request-error';
import { describe, expect, it, vi } from 'vitest';

const requestError = (status: number) =>
  new RequestError('failed', status, { request: { method: 'GET', url: 'https://api.github.com/', headers: {} } });

/** Fakes the part of GitHub that leases use: each repository's lease ref, as the age of its commit in minutes. */
function fakeGitHub(leaseAges: Record<string, number>, options: { loseRace?: string } = {}): OctokitRestApi {
  const date = (repo: string) => new Date(Date.now() - (leaseAges[repo] ?? 0) * 60_000).toISOString();

  return {
    rest: {
      git: {
        getRef: vi.fn(async ({ repo, ref }) => {
          if (ref === 'e2e/lease' && !(repo in leaseAges)) {
            throw requestError(404);
          }
          return { data: { object: { sha: ref } } };
        }),
        getCommit: vi.fn(async ({ repo }) => ({ data: { tree: { sha: 'tree' }, committer: { date: date(repo) } } })),
        createCommit: vi.fn(async () => ({ data: { sha: 'new' } })),
        createRef: vi.fn(async ({ repo }) => {
          if (repo === options.loseRace) {
            throw requestError(422);
          }
          return {};
        }),
        updateRef: vi.fn(async ({ repo }) => {
          if (repo === options.loseRace) {
            throw requestError(422);
          }
          return {};
        }),
      },
    },
  } as unknown as OctokitRestApi;
}

describe('e2e/harness/lease', () => {
  describe('acquireWikiRepository()', () => {
    it('should take the first repository without a lease', async () => {
      const octokit = fakeGitHub({ 'wiki-1': 1 });

      expect(await acquireWikiRepository(octokit, 'sandbox', 0)).toEqual({ repo: 'wiki-2', sha: 'new' });
      expect(octokit.rest.git.createRef).toHaveBeenCalledExactlyOnceWith({
        owner: 'sandbox',
        repo: 'wiki-2',
        ref: 'refs/e2e/lease',
        sha: 'new',
      });
    });

    it('should move on when another run gets the lease first', async () => {
      expect(await acquireWikiRepository(fakeGitHub({}, { loseRace: 'wiki-1' }), 'sandbox', 0)).toMatchObject({
        repo: 'wiki-2',
      });
      expect(
        await acquireWikiRepository(fakeGitHub({ 'wiki-1': 60 }, { loseRace: 'wiki-1' }), 'sandbox', 0),
      ).toMatchObject({ repo: 'wiki-2' });
    });

    it('should start at the given repository and wrap around', async () => {
      expect(await acquireWikiRepository(fakeGitHub({}), 'sandbox', 2)).toMatchObject({ repo: 'wiki-3' });
      expect(await acquireWikiRepository(fakeGitHub({ 'wiki-4': 1, 'wiki-5': 1 }), 'sandbox', 3)).toMatchObject({
        repo: 'wiki-1',
      });
    });

    it('should start at a random repository when not told where', async () => {
      const starts = new Set<string>();
      for (let attempt = 0; attempt < 50 && starts.size < 2; attempt++) {
        starts.add((await acquireWikiRepository(fakeGitHub({}), 'sandbox')).repo);
      }

      expect(starts.size).toBe(2);
    });

    it('should take over the lease of a run that was canceled, without forcing', async () => {
      const ages = Object.fromEntries(WIKI_REPOSITORIES.map((repo) => [repo, repo === 'wiki-3' ? 60 : 1]));
      const octokit = fakeGitHub(ages);

      expect(await acquireWikiRepository(octokit, 'sandbox', 0)).toEqual({ repo: 'wiki-3', sha: 'new' });
      expect(octokit.rest.git.updateRef).toHaveBeenCalledExactlyOnceWith({
        owner: 'sandbox',
        repo: 'wiki-3',
        ref: 'e2e/lease',
        sha: 'new',
      });
    });
  });

  describe('releaseWikiRepository()', () => {
    it('should delete its own lease only', async () => {
      const deleteRef = vi.fn(async () => ({}));
      const octokit = {
        rest: { git: { getRef: vi.fn(async () => ({ data: { object: { sha: 'current' } } })), deleteRef } },
      } as unknown as OctokitRestApi;

      await releaseWikiRepository(octokit, 'sandbox', { repo: 'wiki-1', sha: 'taken-over' });
      expect(deleteRef).not.toHaveBeenCalled();

      await releaseWikiRepository(octokit, 'sandbox', { repo: 'wiki-1', sha: 'current' });
      expect(deleteRef).toHaveBeenCalledExactlyOnceWith({ owner: 'sandbox', repo: 'wiki-1', ref: 'e2e/lease' });
    });
  });
});
