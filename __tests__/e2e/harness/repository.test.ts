import { deleteLeftoverRepositories } from '@/tests/e2e/harness/repository';
import type { OctokitRestApi } from '@/types';
import { describe, expect, it, vi } from 'vitest';

describe('e2e/harness/repository', () => {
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
