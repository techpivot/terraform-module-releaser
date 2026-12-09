import { existsSync, readFileSync } from 'node:fs';
import { clearContextForTesting, context, getContext } from '@/context';
import { createPullRequestMock } from '@/mocks/context';
import { info, startGroup } from '@actions/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The global setup auto-mocks @/context; unmock it here so this test suite
// exercises the real implementation.
vi.unmock('@/context');

// Mock node:fs required for reading pull-request file information (Note: Appears we can't spy on functions via node:fs)
vi.mock('node:fs', async () => {
  const original = await vi.importActual('node:fs');
  return {
    ...original,
    existsSync: vi.fn(),
    readFileSync: vi.fn(),
  };
});

describe('context', () => {
  // Mock implementations for fs just in this current test
  const mockExistsSync = vi.mocked(existsSync);
  const mockReadFileSync = vi.mocked(readFileSync);

  const requiredEnvVars = [
    'GITHUB_EVENT_NAME',
    'GITHUB_REPOSITORY',
    'GITHUB_EVENT_PATH',
    'GITHUB_SERVER_URL',
    'GITHUB_WORKSPACE',
  ];

  beforeEach(() => {
    clearContextForTesting();

    mockExistsSync.mockImplementation(() => true);
    mockReadFileSync.mockImplementation(() => {
      return JSON.stringify(createPullRequestMock());
    });
  });

  describe('environment variable validation', () => {
    for (const envVar of requiredEnvVars) {
      it(`should throw an error if ${envVar} is not set`, () => {
        // Set the specific environment variable to undefined, but keep others set
        vi.stubEnv(envVar, undefined);

        expect(() => getContext()).toThrow(
          new Error(
            `The ${envVar} environment variable is missing or invalid. This variable should be automatically set by GitHub for each workflow run. If this variable is missing or not correctly set, it indicates a serious issue with the GitHub Actions environment, potentially affecting the execution of subsequent steps in the workflow. Please review the workflow setup or consult the documentation for proper configuration.`,
          ),
        );
      });
    }
  });

  describe('event validation', () => {
    it('should throw error when event is not pull_request', () => {
      vi.stubEnv('GITHUB_EVENT_NAME', 'push');
      expect(() => getContext()).toThrow('This workflow is not running in the context of a pull request');
    });

    it('should throw error when event path does not exist', () => {
      vi.stubEnv('GITHUB_EVENT_PATH', '/path/to/nonexistent/event.json');
      mockExistsSync.mockReturnValue(false);
      expect(() => getContext()).toThrow('Specified GITHUB_EVENT_PATH /path/to/nonexistent/event.json does not exist');
    });

    describe('payload shape', () => {
      const valid = createPullRequestMock();
      const withPullRequest = (overrides: Record<string, unknown>) => ({
        ...valid,
        pull_request: { ...valid.pull_request, ...overrides },
      });

      // JSON.stringify() drops properties whose value is undefined, which is how a field is made absent here.
      it.each([
        { reason: 'is not an object', payload: 'pull_request' },
        { reason: 'is null', payload: null },
        { reason: 'has none of the expected fields', payload: { invalid: 'payload' } },
        { reason: 'has no action', payload: { ...valid, action: undefined } },
        { reason: 'has an action that is not a string', payload: { ...valid, action: 1 } },
        { reason: 'has no pull_request', payload: { ...valid, pull_request: undefined } },
        { reason: 'has a null pull_request', payload: { ...valid, pull_request: null } },
        { reason: 'has a pull request number that is not a number', payload: withPullRequest({ number: '123' }) },
        { reason: 'has a title that is not a string', payload: withPullRequest({ title: null }) },
        { reason: 'has a body that is neither a string nor null', payload: withPullRequest({ body: 5 }) },
        { reason: 'has no base', payload: withPullRequest({ base: undefined }) },
        { reason: 'has a null base', payload: withPullRequest({ base: null }) },
        { reason: 'has a base without a ref', payload: withPullRequest({ base: {} }) },
        { reason: 'has a merged flag that is not a boolean', payload: withPullRequest({ merged: 'true' }) },
        { reason: 'has a merge commit sha that is not a string', payload: withPullRequest({ merge_commit_sha: 123 }) },
        { reason: 'has no repository', payload: { ...valid, repository: undefined } },
        { reason: 'has a null repository', payload: { ...valid, repository: null } },
        { reason: 'has a repository without a full name', payload: { ...valid, repository: {} } },
      ])('should throw when the payload $reason', ({ payload }) => {
        mockReadFileSync.mockReturnValue(JSON.stringify(payload));

        expect(() => getContext()).toThrow(
          new Error('Event payload did not match expected pull_request event payload'),
        );
      });

      it.each([
        { reason: 'has no merged flag', overrides: { merged: undefined } },
        { reason: 'has a null merged flag', overrides: { merged: null } },
        { reason: 'has no merge commit sha', overrides: { merge_commit_sha: undefined } },
        { reason: 'has a null merge commit sha', overrides: { merge_commit_sha: null } },
      ])('should accept a payload that $reason', ({ overrides }) => {
        mockReadFileSync.mockReturnValue(JSON.stringify(withPullRequest(overrides)));

        expect(() => getContext()).not.toThrow();
      });
    });
  });

  describe('initialization', () => {
    it('should maintain singleton instance across multiple imports', () => {
      expect(startGroup).toHaveBeenCalledTimes(0);
      const firstInstance = getContext();
      expect(startGroup).toHaveBeenCalledTimes(1);
      expect(startGroup).toBeCalledWith('Initializing Context');
      const secondInstance = getContext();
      expect(startGroup).toHaveBeenCalledTimes(1);
      expect(firstInstance).toBe(secondInstance);
    });

    it('should initialize with valid properties for non-merge event', () => {
      mockReadFileSync.mockImplementation(() => {
        return JSON.stringify(
          createPullRequestMock({
            action: 'opened',
            pull_request: {
              number: 1323,
              title: 'Test PR',
              body: 'Test PR body',
              merged: false,
            },
            repository: {
              full_name: 'techpivot/terraform-module-releaser',
            },
          }),
        );
      });
      expect(getContext()).toMatchObject({
        repo: {
          owner: 'techpivot',
          repo: 'terraform-module-releaser',
        },
        repoUrl: 'https://github.com/techpivot/terraform-module-releaser',
        prNumber: 1323,
        prTitle: 'Test PR',
        prBody: 'Test PR body',
        issueNumber: 1323,
        workspaceDir: '/workspace',
        baseRef: 'main',
        mergeCommitSha: 'abc123merge',
        isPrMergeEvent: false,
      });
    });

    it('should expose a null merge commit sha when the payload has none', () => {
      mockReadFileSync.mockImplementation(() => {
        return JSON.stringify(
          createPullRequestMock({
            pull_request: {
              merge_commit_sha: null,
            },
          }),
        );
      });

      expect(getContext().mergeCommitSha).toBeNull();
    });

    it('should expose the base ref the pull request targets', () => {
      mockReadFileSync.mockImplementation(() => {
        return JSON.stringify(
          createPullRequestMock({
            pull_request: {
              base: { ref: 'release/1.x' },
            },
          }),
        );
      });

      expect(getContext().baseRef).toBe('release/1.x');
    });

    it('should initialize as merge event', () => {
      mockReadFileSync.mockImplementation(() => {
        return JSON.stringify(
          createPullRequestMock({
            action: 'closed',
            pull_request: {
              merged: true,
            },
          }),
        );
      });
      expect(getContext().isPrMergeEvent).toBe(true);
    });

    it.each([
      { reason: 'is false', merged: false },
      { reason: 'is null', merged: null },
      { reason: 'is absent', merged: undefined },
    ])('should not be a merge event when a pull request is closed and merged $reason', ({ merged }) => {
      const payload = createPullRequestMock({ action: 'closed' });
      mockReadFileSync.mockReturnValue(
        JSON.stringify({ ...payload, pull_request: { ...payload.pull_request, merged } }),
      );

      expect(getContext().isPrMergeEvent).toBe(false);
    });

    it('should not be a merge event when a merged pull request is not being closed', () => {
      mockReadFileSync.mockReturnValue(
        JSON.stringify(createPullRequestMock({ action: 'edited', pull_request: { merged: true } })),
      );

      expect(getContext().isPrMergeEvent).toBe(false);
    });

    it('should expose a null merge commit sha when the payload omits it', () => {
      const payload = createPullRequestMock();
      mockReadFileSync.mockReturnValue(
        JSON.stringify({ ...payload, pull_request: { ...payload.pull_request, merge_commit_sha: undefined } }),
      );

      expect(getContext().mergeCommitSha).toBeNull();
    });

    it('should initialize with trimmed pull request title', () => {
      const prTitle = 'Test PR with space ';
      mockReadFileSync.mockImplementation(() => {
        return JSON.stringify(
          createPullRequestMock({
            action: 'test',
            pull_request: {
              title: prTitle,
            },
          }),
        );
      });
      expect(getContext().prTitle).toEqual(prTitle.trim());
    });

    it('should initialize and output only summary of long pull request body', () => {
      const prBody = 'Test PR with long long title that extends past the 57 character mark';
      mockReadFileSync.mockImplementation(() => {
        return JSON.stringify(
          createPullRequestMock({
            action: 'test',
            pull_request: {
              body: prBody,
            },
          }),
        );
      });

      getContext();
      expect(info).toHaveBeenCalledWith(`Pull Request Body: ${prBody.slice(0, 57)}...`);
    });

    it('should initialize with null pull request body', () => {
      mockReadFileSync.mockImplementation(() => {
        return JSON.stringify(
          createPullRequestMock({
            action: 'test',
            pull_request: {
              body: null,
            },
          }),
        );
      });
      expect(getContext().prBody).toEqual('');
    });

    it('should use custom GITHUB_API_URL when provided', () => {
      const customApiUrl = 'https://github.example.com/api/v3';
      vi.stubEnv('GITHUB_API_URL', customApiUrl);

      const context = getContext();

      // Check that the context was created (which means the custom API URL was used)
      expect(context).toBeDefined();
      expect(context.octokit).toBeDefined();
    });

    it('should use default GITHUB_API_URL when not provided', () => {
      // Ensure GITHUB_API_URL is not set to test the default fallback
      vi.stubEnv('GITHUB_API_URL', undefined);

      const context = getContext();

      // Check that the context was created with default API URL
      expect(context).toBeDefined();
      expect(context.octokit).toBeDefined();
    });
  });

  describe('context proxy', () => {
    it('should proxy context properties', () => {
      const proxyRepo = context.repo;
      const getterRepo = getContext().repo;
      expect(proxyRepo).toEqual(getterRepo);
      expect(startGroup).toHaveBeenCalledWith('Initializing Context');
      expect(info).toHaveBeenCalledTimes(13);

      // Reset mock call counts/history via mockClear()
      vi.mocked(info).mockClear();
      vi.mocked(startGroup).mockClear();

      // Second access should not trigger initialization
      const _prNumber = context.prNumber; // Intentionally access a property with no usage
      expect(startGroup).not.toHaveBeenCalled();
      expect(info).not.toHaveBeenCalled();
    });
  });

  describe('clearContextForTesting()', () => {
    it('should only clear context in test environment', () => {
      const originalEnv = process.env.NODE_ENV;

      try {
        // Get initial context
        const initialContext = getContext();
        expect(initialContext).toBeDefined();

        // Should clear successfully in test environment
        clearContextForTesting();
        const newContext = getContext();
        expect(newContext).toBeDefined();

        // Temporarily change to non-test environment
        process.env.NODE_ENV = 'production';

        // Should not clear in non-test environment
        clearContextForTesting();
        // Context should still be the same instance
        const sameContext = getContext();
        expect(sameContext).toBe(newContext);
      } finally {
        // Restore environment
        process.env.NODE_ENV = originalEnv;
        clearContextForTesting();
      }
    });
  });
});
