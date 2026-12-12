import { deleteLeftoverRepositories, Repository } from '@/tests/e2e/harness/repository';
import type { OctokitRestApi } from '@/types';
import { RequestError } from '@octokit/request-error';
import { describe, expect, it, vi } from 'vitest';

const notFound = () =>
  new RequestError('Not Found', 404, { request: { method: 'GET', url: 'https://api.github.com/', headers: {} } });

/**
 * A Git database API with a repository whose branches are given, and which hands out a new SHA for each tree and commit.
 *
 * @param branches - Head commit of each branch
 * @returns The API's methods
 */
function createGitApi(branches: Record<string, string>) {
  return {
    getRef: vi.fn(async ({ ref }: { ref: string }) => {
      const sha = branches[ref.replace('heads/', '')];
      if (sha === undefined) {
        throw notFound();
      }
      return { data: { object: { sha } } };
    }),
    getCommit: vi.fn(async ({ commit_sha: sha }: { commit_sha: string }) => ({
      data: { tree: { sha: `tree-of-${sha}` } },
    })),
    createTree: vi.fn(async () => ({ data: { sha: 'new-tree' } })),
    createCommit: vi.fn(async () => ({ data: { sha: 'new-commit' } })),
    createRef: vi.fn(async () => ({})),
    updateRef: vi.fn(async () => ({})),
  };
}

describe('e2e/harness/repository', () => {
  const target = { owner: 'sandbox', repo: 'e2e-test' };
  const file = { path: 'main.tf', mode: '100644', type: 'blob', content: 'resource' };

  describe('Repository.commit()', () => {
    it('should add to the files of the branch it commits to', async () => {
      const git = createGitApi({ main: 'main-sha', feature: 'feature-sha' });
      const repository = new Repository({ rest: { git } } as unknown as OctokitRestApi, 'sandbox', 'e2e-test');

      await expect(repository.commit('feature', 'feat: change', { 'main.tf': 'resource' })).resolves.toBe('new-commit');

      expect(git.createTree).toHaveBeenCalledExactlyOnceWith({
        ...target,
        tree: [file],
        base_tree: 'tree-of-feature-sha',
      });
      expect(git.createCommit).toHaveBeenCalledExactlyOnceWith({
        ...target,
        message: 'feat: change',
        tree: 'new-tree',
        parents: ['feature-sha'],
      });
      expect(git.updateRef).toHaveBeenCalledExactlyOnceWith({ ...target, ref: 'heads/feature', sha: 'new-commit' });
    });

    it('should start a new branch from main', async () => {
      const git = createGitApi({ main: 'main-sha' });
      const repository = new Repository({ rest: { git } } as unknown as OctokitRestApi, 'sandbox', 'e2e-test');

      await repository.commit('feature', 'feat: change', { 'main.tf': 'resource' });

      expect(git.createCommit).toHaveBeenCalledWith(expect.objectContaining({ parents: ['main-sha'] }));
      expect(git.createRef).toHaveBeenCalledExactlyOnceWith({
        ...target,
        ref: 'refs/heads/feature',
        sha: 'new-commit',
      });
    });
  });

  describe('Repository.replaceFiles()', () => {
    it('should start main over with one commit that holds only the given files', async () => {
      const git = createGitApi({ main: 'main-sha' });
      const repository = new Repository({ rest: { git } } as unknown as OctokitRestApi, 'sandbox', 'e2e-test');

      await expect(repository.replaceFiles('chore: set up', { 'main.tf': 'resource' })).resolves.toBe('new-commit');

      expect(git.getCommit).not.toHaveBeenCalled();
      expect(git.createTree).toHaveBeenCalledExactlyOnceWith({ ...target, tree: [file] });
      expect(git.createCommit).toHaveBeenCalledExactlyOnceWith({
        ...target,
        message: 'chore: set up',
        tree: 'new-tree',
        parents: [],
      });
      expect(git.updateRef).toHaveBeenCalledExactlyOnceWith({
        ...target,
        ref: 'heads/main',
        sha: 'new-commit',
        force: true,
      });
    });

    it('should fail when the repository has no main branch yet', async () => {
      const git = createGitApi({});
      const repository = new Repository({ rest: { git } } as unknown as OctokitRestApi, 'sandbox', 'e2e-test');

      await expect(repository.replaceFiles('chore: set up', { 'main.tf': 'resource' })).rejects.toThrow(
        'No main branch in https://github.com/sandbox/e2e-test',
      );
      expect(git.updateRef).not.toHaveBeenCalled();
    });
  });

  describe('deleteLeftoverRepositories()', () => {
    it('should delete old throwaway repositories and nothing else', async () => {
      const deleteRepository = vi.fn(async () => ({}));
      const octokit = {
        paginate: vi.fn(async () => [
          { name: 'e2e-old', created_at: '2026-01-01T00:00:00Z' },
          { name: 'e2e-recent', created_at: '2026-01-09T00:00:00Z' },
          { name: 'wiki-1', created_at: '2026-01-01T00:00:00Z' },
          { name: 'not-e2e-old', created_at: '2026-01-01T00:00:00Z' },
          { name: 'e2e-undated', created_at: null },
        ]),
        rest: { repos: { listForOrg: vi.fn(), delete: deleteRepository } },
      } as unknown as OctokitRestApi;

      const deleted = await deleteLeftoverRepositories(octokit, 'sandbox', Date.parse('2026-01-10T00:00:00Z'));

      expect(deleted).toEqual(['e2e-old']);
      expect(deleteRepository).toHaveBeenCalledExactlyOnceWith({ owner: 'sandbox', repo: 'e2e-old' });
    });
  });
});
