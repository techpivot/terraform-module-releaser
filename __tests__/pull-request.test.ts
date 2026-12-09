import { config } from '@/mocks/config';
import { context } from '@/mocks/context';
import {
  addPostReleaseComment,
  addReleasePlanComment,
  getPullRequestCommits,
  hasLegacyPostReleaseComment,
} from '@/pull-request';
import type { TerraformModule } from '@/terraform-module';
import { stubOctokitImplementation, stubOctokitReturnData } from '@/tests/helpers/octokit';
import { createMockReleaseOutcome, createMockTerraformModule } from '@/tests/helpers/terraform-module';
import type { GitHubRelease, ReleaseOutcome } from '@/types';
import {
  BRANDING_COMMENT,
  LEGACY_PR_RELEASE_COMMENT_MARKER,
  PR_RELEASE_COMMENT_MARKER,
  PR_SUMMARY_MARKER,
  WIKI_STATUS,
} from '@/utils/constants';
import { debug, endGroup, info, startGroup, warning } from '@actions/core';
import { RequestError } from '@octokit/request-error';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

describe('pull-request', () => {
  describe('hasLegacyPostReleaseComment()', () => {
    beforeEach(() => {
      context.useMockOctokit();
    });

    it('returns true when a legacy (pre-marker-scheme) release comment is present', async () => {
      stubOctokitReturnData('issues.listComments', {
        data: [
          { id: 1, body: 'Some comment' },
          { id: 2, body: `${LEGACY_PR_RELEASE_COMMENT_MARKER}\nThe following modules have been released:` },
        ],
      });
      expect(await hasLegacyPostReleaseComment()).toBe(true);
    });

    it('returns false when only the current (versioned) release marker is present', async () => {
      stubOctokitReturnData('issues.listComments', {
        data: [{ id: 1, body: `${PR_RELEASE_COMMENT_MARKER}\nThe following modules have been released:` }],
      });
      expect(await hasLegacyPostReleaseComment()).toBe(false);
    });

    it('returns false when there are no release comments', async () => {
      stubOctokitReturnData('issues.listComments', { data: [] });
      expect(await hasLegacyPostReleaseComment()).toBe(false);
    });

    it('fails closed (throws) when listing comments fails', async () => {
      // A transient failure must never be reported as "not legacy": that is indistinguishable from a
      // genuine absence and would let a legacy pull request over-bump and double-release. Failing is
      // cheap because the re-run is idempotent.
      vi.mocked(context.octokit.rest.issues.listComments).mockRejectedValueOnce(
        new RequestError('boom', 500, {
          request: { method: 'GET', url: '', headers: {} },
          response: { status: 500, url: '', headers: {}, data: {} },
        }),
      );
      await expect(hasLegacyPostReleaseComment()).rejects.toThrow('Failed to check for a legacy release comment: boom');

      // Non-Error branch (String(error))
      vi.mocked(context.octokit.rest.issues.listComments).mockRejectedValueOnce('string failure');
      await expect(hasLegacyPostReleaseComment()).rejects.toThrow(
        'Failed to check for a legacy release comment: string failure',
      );
    });

    it('wraps a 403 with actionable permissions remediation', async () => {
      vi.mocked(context.octokit.rest.issues.listComments).mockRejectedValueOnce(
        new RequestError('Resource not accessible by integration', 403, {
          request: { method: 'GET', url: '', headers: {} },
          response: { status: 403, url: '', headers: {}, data: {} },
        }),
      );

      await expect(hasLegacyPostReleaseComment()).rejects.toThrow(
        'Unable to read and write pull requests due to insufficient permissions',
      );
    });
  });

  describe('getPullRequestCommits() - real API queries', () => {
    beforeAll(async () => {
      if (!process.env.GITHUB_TOKEN) {
        throw new Error('GITHUB_TOKEN environment variable must be set for these tests');
      }
      await context.useRealOctokit();
    });

    afterAll(() => {
      context.useMockOctokit();
    });

    it('should fetch commits from PR #4 correctly', async () => {
      context.set({
        repo: {
          owner: 'techpivot',
          repo: 'terraform-module-releaser',
        },
        prNumber: 4,
      });

      const commits = await getPullRequestCommits();

      expect(commits).toHaveLength(2);
      expect(commits[0]).toHaveProperty('sha');
      expect(commits[0]).toHaveProperty('message');
      expect(commits[0]).toHaveProperty('files');

      expect(commits).toStrictEqual([
        {
          message: 'feat: add screenshots for documentation',
          sha: '7f614091a80fb05a10659f4a5b8df9fee4fdea58',
          files: [
            '.github/linters/.markdown-lint.yml',
            'README.md',
            'screenshots/module-contents-explicit-dir-only.jpg',
            'screenshots/pr-initial-module-release.jpg',
            'screenshots/pr-separate-modules-updating.jpg',
            'screenshots/release-details.jpg',
            'screenshots/wiki-changelog.jpg',
            'screenshots/wiki-module-example.jpg',
            'screenshots/wiki-sidebar.jpg',
            'screenshots/wiki-usage.jpg',
          ],
        },
        {
          message: 'docs: ensure GitHub wiki is enabled and initialized before action execution',
          sha: '8c2c39eb20e8fab10fd2fd1263d0e39cf371eebf',
          files: ['.github/workflows/ci.yml', 'README.md'],
        },
      ]);

      expect(startGroup).toHaveBeenCalledWith('Fetching pull request commits');
      expect(info).toHaveBeenCalledWith('Found 2 commits.');
      expect(debug).toHaveBeenCalledWith(JSON.stringify(commits, null, 2));
      expect(endGroup).toBeCalledTimes(1);
    });
  });

  describe('getPullRequestCommits()', () => {
    beforeAll(() => {
      context.useMockOctokit();
    });

    it('should process commits and their files correctly', async () => {
      stubOctokitReturnData('pulls.listFiles', {
        status: 200,
        data: [{ filename: 'file1.tf' }, { filename: 'file2.tf' }, { filename: 'file3.tf' }, { filename: 'file4.tf' }],
      });
      stubOctokitReturnData('pulls.listCommits', {
        status: 200,
        data: [
          { sha: 'sha1', commit: { message: 'First commit' } },
          { sha: 'sha2', commit: { message: 'Second commit' } },
        ],
      });
      stubOctokitImplementation('repos.getCommit', async ({ ref }) => {
        return {
          data: {
            files:
              ref === 'sha1'
                ? [{ filename: 'file1.tf' }, { filename: 'file2.tf' }]
                : [{ filename: 'file3.tf' }, { filename: 'file4.tf' }],
          },
          status: 200,
          url: `https://api.github.com/repos/techpivot/terraform-module-releaser/commit/${ref}`,
          headers: {},
        };
      });

      stubOctokitImplementation('repos.getCommit', ({ ref }) => ({
        data: {
          files:
            ref === 'sha1'
              ? [{ filename: 'file1.tf' }, { filename: 'file2.tf' }]
              : [{ filename: 'file3.tf' }, { filename: 'file4.tf' }],
        },
        status: 200,
        url: `https://api.github.com/repos/techpivot/terraform-module-releaser/commit/${ref}`,
        headers: {},
      }));

      const commits = await getPullRequestCommits();

      expect(vi.mocked(startGroup).mock.calls).toEqual([['Fetching pull request commits']]);
      expect(vi.mocked(info).mock.calls).toEqual([
        ['Found 4 files changed in pull request.'],
        [JSON.stringify(Array.from(['file1.tf', 'file2.tf', 'file3.tf', 'file4.tf']), null, 2)],
        ['Found 2 commits.'],
      ]);
      expect(endGroup).toBeCalledTimes(1);
      expect(commits).toStrictEqual([
        {
          message: 'First commit',
          sha: 'sha1',
          files: ['file1.tf', 'file2.tf'],
        },
        {
          message: 'Second commit',
          sha: 'sha2',
          files: ['file3.tf', 'file4.tf'],
        },
      ]);
    });

    it('should output text for singular', async () => {
      stubOctokitReturnData('pulls.listFiles', {
        status: 200,
        data: [{ filename: 'file1.tf' }],
      });
      stubOctokitReturnData('pulls.listCommits', {
        status: 200,
        data: [{ sha: 'sha1', commit: { message: 'First commit' } }],
      });

      await getPullRequestCommits();
      expect(info).toHaveBeenCalledWith('Found 1 file changed in pull request.');
      expect(info).toHaveBeenCalledWith('Found 1 commit.');
      expect(endGroup).toBeCalledTimes(1);
    });

    it('should handle commits with no files (undefined)', async () => {
      stubOctokitReturnData('pulls.listFiles', {
        status: 200,
        data: [{ filename: 'file1.tf' }, { filename: 'file2.tf' }, { filename: 'file3.tf' }, { filename: 'file4.tf' }],
      });
      stubOctokitReturnData('pulls.listCommits', {
        status: 200,
        data: [
          { sha: 'sha1', commit: { message: 'First commit' } },
          { sha: 'sha2', commit: { message: 'Second commit' } },
        ],
      });
      stubOctokitImplementation('repos.getCommit', async ({ ref }) => {
        return {
          data: ref === 'sha1' ? { files: [{ filename: 'file1.tf' }, { filename: 'file2.tf' }] } : { files: undefined },
          status: 200,
          url: `https://api.github.com/repos/techpivot/terraform-module-releaser/commit/${ref}`,
          headers: {},
        };
      });

      const commits = await getPullRequestCommits();
      expect(vi.mocked(info).mock.calls).toEqual([
        ['Found 4 files changed in pull request.'],
        [JSON.stringify(Array.from(['file1.tf', 'file2.tf', 'file3.tf', 'file4.tf']), null, 2)],
        ['Found 2 commits.'],
      ]);
      expect(endGroup).toBeCalledTimes(1);
      expect(commits).toStrictEqual([
        {
          message: 'First commit',
          sha: 'sha1',
          files: ['file1.tf', 'file2.tf'],
        },
        {
          message: 'Second commit',
          sha: 'sha2',
          files: [],
        },
      ]);
    });

    it('should handle empty commits list', async () => {
      stubOctokitReturnData('pulls.listCommits', { data: [] });
      stubOctokitReturnData('pulls.listFiles', { data: [] });

      const commits = await getPullRequestCommits();

      expect(commits).toHaveLength(0);
      expect(info).toHaveBeenCalledWith('Found 0 commits.');
      expect(endGroup).toBeCalledTimes(1);
    });

    it('should handle 403 error gracefully', async () => {
      const errorMessage = 'Resource not accessible by integration';
      const requestError = new RequestError(errorMessage, 403, {
        request: { method: 'GET', url: '', headers: {} },
        response: { status: 403, url: '', headers: {}, data: {} },
      });

      vi.mocked(context.octokit.rest.pulls.listFiles).mockRejectedValueOnce(requestError);
      await expect(getPullRequestCommits()).rejects.toThrow(
        `Unable to read and write pull requests due to insufficient permissions. Ensure the workflow permissions.pull-requests is set to "write".\n${errorMessage}`,
      );

      vi.mocked(context.octokit.rest.pulls.listCommits).mockRejectedValueOnce(requestError);
      await expect(getPullRequestCommits()).rejects.toThrow(
        `Unable to read and write pull requests due to insufficient permissions. Ensure the workflow permissions.pull-requests is set to "write".\n${errorMessage}`,
      );
    });

    it('should handle request errors', async () => {
      const errorMessage = 'Generic error testing';
      const requestError = new RequestError(errorMessage, 410, {
        request: { method: 'GET', url: '', headers: {} },
        response: { status: 410, url: '', headers: {}, data: {} },
      });
      const expectedErrorString = `Error getting changed files in PR: ${errorMessage}`;

      vi.mocked(context.octokit.rest.pulls.listFiles).mockRejectedValueOnce(requestError);
      await expect(getPullRequestCommits()).rejects.toThrow(expectedErrorString);

      vi.mocked(context.octokit.rest.pulls.listCommits).mockRejectedValueOnce(requestError);
      await expect(getPullRequestCommits()).rejects.toThrow(errorMessage);

      vi.mocked(context.octokit.rest.pulls.listFiles).mockImplementationOnce(() => {
        throw errorMessage; // Throwing a string directly
      });

      try {
        await getPullRequestCommits();
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe(expectedErrorString);
        expect((error as Error).cause).not.toBeInstanceOf(RequestError);
      }
    });
  });

  describe('addReleasePlanComment()', () => {
    const terraformModules: TerraformModule[] = [
      createMockTerraformModule({
        directory: '/module1',
        tags: ['module1/v1.0.0'],
        commits: [{ sha: 'abc123', message: 'message1', files: ['file1.tf'] }],
      }),
      createMockTerraformModule({
        directory: '/module2',
        tags: ['module2/v1.5.0'],
        commits: [{ sha: 'def456', message: 'commit message 1', files: ['file2.tf'] }],
      }),
      createMockTerraformModule({
        directory: '/new-module1',
        tags: [],
        commits: [{ sha: 'ghi789', message: 'message1', files: ['file3.tf'] }],
      }),
    ];

    const mockReleasesToDelete: GitHubRelease[] = [
      {
        id: 123,
        title: 'legacy-module/v1.0.0',
        body: 'Release notes',
        tagName: 'legacy-module/v1.0.0',
      },
    ];

    const mockTagsToDelete = ['legacy-module/v1.0.0', 'old-module/v2.0.0'];

    beforeEach(() => {
      context.useMockOctokit();
      vi.clearAllMocks();
    });

    it('should create a comment for terraform module updates', async () => {
      const newCommentId = 12345;
      stubOctokitReturnData('issues.createComment', {
        data: { id: newCommentId, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
      stubOctokitReturnData('issues.listComments', { data: [] });

      await addReleasePlanComment(terraformModules, mockReleasesToDelete, mockTagsToDelete, {
        status: WIKI_STATUS.SUCCESS,
      });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringMatching('| Module | Release Type | Latest Version | New Version |'),
        }),
      );
      expect(startGroup).toHaveBeenCalledWith('Adding pull request release plan comment');
      expect(info).toHaveBeenCalledWith(
        `Posted comment ${newCommentId} @ https://github.com/org/repo/pull/1#issuecomment-1`,
      );
      expect(endGroup).toHaveBeenCalled();
    });

    it('should create a comment accordingly based on legacy tags flag', async () => {
      const newCommentId = 12345;
      const terraformModuleNamesToRemove = ['aws/module1'];
      config.set({ deleteLegacyTags: true });
      stubOctokitReturnData('issues.createComment', {
        data: { id: newCommentId, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });

      await addReleasePlanComment(terraformModules, [], terraformModuleNamesToRemove, {
        status: WIKI_STATUS.SUCCESS,
      });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining(
            '**⚠️ The following tag is no longer referenced by any source Terraform modules. It will be automatically deleted.**',
          ),
        }),
      );
      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('`aws/module1`'),
        }),
      );

      config.set({ deleteLegacyTags: false });
      await addReleasePlanComment(terraformModules, [], terraformModuleNamesToRemove, {
        status: WIKI_STATUS.SUCCESS,
      });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('⏸️ Existing tags and releases will be **preserved**'),
        }),
      );
    });

    it('should handle initial release', async () => {
      await addReleasePlanComment(terraformModules, mockReleasesToDelete, mockTagsToDelete, {
        status: WIKI_STATUS.SUCCESS,
      });
      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('🆕 Initial Release'),
        }),
      );
      expect(endGroup).toHaveBeenCalled();
    });

    describe('release type notes', () => {
      const titleNote = '<sup>1</sup> Set by the pull request title. (`analyze-pr-title`)';

      // Modules whose only commit is a minor, a major, and one that matches no rule in either mode
      const minorModule = createMockTerraformModule({
        directory: '/minor-module',
        tags: ['minor-module/v1.0.0'],
        commits: [{ sha: 'abc123', message: 'feat: add option', files: ['main.tf'] }],
      });
      const majorModule = createMockTerraformModule({
        directory: '/major-module',
        tags: ['major-module/v1.0.0'],
        commits: [{ sha: 'def456', message: 'feat!: remove variable', files: ['main.tf'] }],
      });
      const plainModule = createMockTerraformModule({
        directory: '/plain-module',
        tags: ['plain-module/v1.0.0'],
        commits: [{ sha: 'ghi789', message: 'update configuration', files: ['main.tf'] }],
      });
      // A module that has never been released
      const newModule = createMockTerraformModule({
        directory: '/new-module',
        tags: [],
        commits: [{ sha: 'jkl012', message: 'feat: first version', files: ['main.tf'] }],
      });
      const allModules: TerraformModule[] = [minorModule, majorModule, plainModule, newModule];

      /** Posts the release plan for the given modules and returns the comment body that was sent. */
      const getPostedBody = async (modules: TerraformModule[] = allModules): Promise<string> => {
        stubOctokitReturnData('issues.createComment', {
          data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
        });
        stubOctokitReturnData('issues.listComments', { data: [] });

        await addReleasePlanComment(modules, [], [], { status: WIKI_STATUS.SUCCESS });

        return vi.mocked(context.octokit.rest.issues.createComment).mock.calls[0]?.[0]?.body ?? '';
      };

      beforeEach(() => {
        config.resetDefaults();
        context.resetDefaults();
        context.useMockOctokit();
        config.set({ analyzePrTitle: true, semverMode: 'conventional-commits' });
      });

      afterAll(() => {
        config.resetDefaults();
        context.resetDefaults();
      });

      it('should footnote only the versions the pull request title raised', async () => {
        context.set({ prTitle: 'feat!: drop provider v3' });

        const body = await getPostedBody();

        // The title raises the minor and the unmatched module; the major module already has a major commit
        expect(body.match(/\| major \| v1\.0\.0 \| \*\*v2\.0\.0\*\*<sup>1<\/sup> \|/g)).toHaveLength(2);
        expect(body.match(/\| major \| v1\.0\.0 \| \*\*v2\.0\.0\*\* \|/g)).toHaveLength(1);
        expect(body).toContain('| **v1.0.0** | 🆕 Initial Release');
        expect(body).toContain(`${titleNote}\n`);
        expect(body).not.toContain('default level used');
      });

      it('should footnote the default level when the title matches nothing and neither do the commits', async () => {
        context.set({ prTitle: 'Update the modules' });

        const body = await getPostedBody();

        // Two modules take their release type from a commit; the third matches nothing
        expect(body).toContain('| minor | v1.0.0 | **v1.1.0** |');
        expect(body).toContain('| major | v1.0.0 | **v2.0.0** |');
        expect(body).toContain('| patch | v1.0.0 | **v1.0.1**<sup>1</sup> |');
        expect(body).toContain('<sup>1</sup> No Conventional Commit found; default level used.\n');
        expect(body).not.toContain('Set by the pull request title');
      });

      it.each([
        {
          name: 'conventional-commits',
          semverMode: 'conventional-commits' as const,
          note: '<sup>1</sup> No Conventional Commit found; default level used.',
        },
        {
          name: 'keywords',
          semverMode: 'keywords' as const,
          note: '<sup>1</sup> No keyword matched; default level used.',
        },
      ])(
        'should footnote the default level in $name mode with analyze-pr-title disabled',
        async ({ semverMode, note }) => {
          config.set({ analyzePrTitle: false, semverMode });
          context.set({ prTitle: 'feat!: drop provider v3' });

          const body = await getPostedBody([minorModule, plainModule]);

          expect(body).toContain('| minor | v1.0.0 | **v1.1.0** |');
          expect(body).toContain('| patch | v1.0.0 | **v1.0.1**<sup>1</sup> |');
          expect(body).toContain(`${note}\n`);
          expect(body).not.toContain('Set by the pull request title');
        },
      );

      it.each([
        {
          name: 'every release type comes from a commit',
          analyzePrTitle: false,
          prTitle: 'feat!: drop provider v3',
          modules: [minorModule, majorModule],
        },
        {
          name: 'the title only ties the commits',
          analyzePrTitle: true,
          prTitle: 'feat: add another option',
          modules: [minorModule],
        },
        {
          name: 'a commit outranks the title',
          analyzePrTitle: true,
          prTitle: 'fix: correct typo',
          modules: [minorModule, majorModule],
        },
        {
          name: 'every module is an initial release',
          analyzePrTitle: true,
          prTitle: 'feat!: drop provider v3',
          modules: [newModule],
        },
      ])('should add no notes when $name', async ({ analyzePrTitle, prTitle, modules }) => {
        config.set({ analyzePrTitle });
        context.set({ prTitle });

        const body = await getPostedBody(modules);

        expect(body).not.toContain('<sup>1</sup>');
        expect(body).not.toContain('analyze-pr-title');
        expect(body).not.toContain('default level used');
      });
    });

    it('should handle empty module updates', async () => {
      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
      stubOctokitReturnData('issues.listComments', { data: [] });

      await addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('No terraform modules updated in this pull request.'),
        }),
      );
    });

    it('should include modules to remove when flag enabled', async () => {
      const modulesToRemove = ['legacy-module1', 'legacy-module2'];

      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
      stubOctokitReturnData('issues.listComments', { data: [] });
      config.set({ deleteLegacyTags: true });

      await addReleasePlanComment([], [], modulesToRemove, { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('`legacy-module1`, `legacy-module2`'),
        }),
      );
    });

    it('should not include modules to remove when flag disabled ', async () => {
      const modulesToRemove = ['legacy-module1', 'legacy-module2'];

      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
      stubOctokitReturnData('issues.listComments', { data: [] });
      config.set({ deleteLegacyTags: false });

      await addReleasePlanComment([], [], modulesToRemove, { status: WIKI_STATUS.SUCCESS });

      const createCommentCalls = vi.mocked(context.octokit.rest.issues.createComment).mock.calls;
      expect(createCommentCalls.length).toBeGreaterThanOrEqual(1);

      // Get the comment body text from the first call
      const commentBody = createCommentCalls[0]?.[0]?.body as string;

      // Ensure both modules are not included in the body
      expect(commentBody).not.toContain('`legacy-module1`');
      expect(commentBody).not.toContain('`legacy-module2`');
      expect(commentBody).toContain('⏸️ Existing tags and releases will be **preserved**');
    });

    it('should handle cleanup when delete-legacy-tags is enabled but no modules to remove', async () => {
      const newCommentId = 12345;
      config.set({ deleteLegacyTags: true });
      stubOctokitReturnData('issues.createComment', {
        data: { id: newCommentId, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
      stubOctokitReturnData('issues.listComments', { data: [] });

      await addReleasePlanComment(terraformModules, [], [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining(
            '✅ All tags and releases are synchronized with the codebase. No cleanup required.',
          ),
        }),
      );
    });

    it('should handle multiple modules to remove with plural warning message', async () => {
      const newCommentId = 12345;
      const terraformModuleNamesToRemove = ['aws/module1', 'aws/module2', 'gcp/module3'];
      config.set({ deleteLegacyTags: true });
      stubOctokitReturnData('issues.createComment', {
        data: { id: newCommentId, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
      stubOctokitReturnData('issues.listComments', { data: [] });

      await addReleasePlanComment(terraformModules, [], terraformModuleNamesToRemove, {
        status: WIKI_STATUS.SUCCESS,
      });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining(
            '**⚠️ The following tags are no longer referenced by any source Terraform modules. They will be automatically deleted.**',
          ),
        }),
      );
      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('`aws/module1`, `aws/module2`, `gcp/module3`'),
        }),
      );
    });

    it('should handle wiki failure status with error message', async () => {
      const newCommentId = 12345;
      const errorSummary = 'Repository does not have wiki enabled';
      stubOctokitReturnData('issues.createComment', {
        data: { id: newCommentId, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
      stubOctokitReturnData('issues.listComments', { data: [] });

      await addReleasePlanComment([], [], [], {
        status: WIKI_STATUS.FAILURE_CHECKOUT,
        errorMessage: errorSummary,
      });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('**⚠️ Failed to checkout wiki:**'),
        }),
      );
      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('```'),
        }),
      );
      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('Please consult the [README.md]'),
        }),
      );
    });

    it('should exclude branding when disabled', async () => {
      const newCommentId = 12345;
      config.set({ disableBranding: true });
      stubOctokitReturnData('issues.createComment', {
        data: { id: newCommentId, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
      stubOctokitReturnData('issues.listComments', { data: [] });

      await addReleasePlanComment(terraformModules, [], [], { status: WIKI_STATUS.SUCCESS });

      const createCommentCalls = vi.mocked(context.octokit.rest.issues.createComment).mock.calls;
      expect(createCommentCalls.length).toBeGreaterThanOrEqual(1);

      // Get the comment body text from the first call
      const commentBody = createCommentCalls[0]?.[0]?.body as string;

      // Ensure branding is not included
      expect(commentBody).not.toContain(BRANDING_COMMENT);
    });

    it('should handle different wiki statuses', async () => {
      const cases = [
        {
          status: WIKI_STATUS.SUCCESS,
          expectedContent: '✅ Enabled',
        },
        {
          status: WIKI_STATUS.FAILURE_CHECKOUT,
          errorMessage: 'Failed to clone',
          expectedContent: '**⚠️ Failed to checkout wiki:**',
        },
        {
          status: WIKI_STATUS.FAILURE_TERRAFORM_DOCS_INSTALL,
          errorMessage: 'binary not found in PATH',
          expectedContent: '**⚠️ terraform-docs installation failed:**',
        },
        {
          status: WIKI_STATUS.DISABLED,
          expectedContent: '🚫 Wiki generation **disabled** via `disable-wiki` flag.',
        },
        {
          status: WIKI_STATUS.FAILURE_TERRAFORM_DOCS_RUN,
          terraformDocsErrors: new Map([['vpc-endpoint', 'Invalid module_ref_mode: bad']]),
          expectedContent: 'terraform-docs validation failed',
        },
        {
          status: WIKI_STATUS.FAILURE_TERRAFORM_DOCS_RUN,
          terraformDocsErrors: new Map([
            ['vpc-endpoint', 'Invalid module_ref_mode: bad'],
            ['s3-bucket-object', 'Invalid module_ref_mode: worse'],
          ]),
          expectedContent: 'terraform-docs validation failed for **2** modules',
        },
        {
          status: WIKI_STATUS.FAILURE_TERRAFORM_DOCS_RUN,
          errorMessage: 'unexpected wiki generation failure',
          expectedContent: '**⚠️ terraform-docs validation failed:**',
        },
        {
          status: WIKI_STATUS.FAILURE_TERRAFORM_DOCS_RUN,
          expectedContent: 'Unknown terraform-docs validation failure.',
        },
      ];

      for (const testCase of cases) {
        stubOctokitReturnData('issues.createComment', {
          data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
        });
        stubOctokitReturnData('issues.listComments', { data: [] });

        await addReleasePlanComment([], [], [], {
          status: testCase.status,
          errorMessage: testCase.errorMessage,
          terraformDocsErrors: testCase.terraformDocsErrors,
        });

        expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
          expect.objectContaining({
            body: expect.stringContaining(testCase.expectedContent),
          }),
        );

        if (testCase.errorMessage) {
          expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
            expect.objectContaining({
              body: expect.stringContaining(testCase.errorMessage),
            }),
          );
        }
      }
    });

    it('should delete previous summary comments', async () => {
      const existingComments = [
        { id: 1, body: `${PR_SUMMARY_MARKER}\nOld comment 1`, created_at: '2024-01-01' },
        { id: 2, body: 'Regular comment', created_at: '2024-01-02' },
        { id: 3, body: `${PR_SUMMARY_MARKER}\nOld comment 2`, created_at: '2024-01-03' },
      ];

      stubOctokitReturnData('issues.createComment', {
        data: { id: 4, html_url: 'https://github.com/org/repo/pull/1#issuecomment-4' },
      });
      stubOctokitReturnData('issues.listComments', { data: existingComments });

      await addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.deleteComment).toHaveBeenCalledTimes(2);
      expect(context.octokit.rest.issues.deleteComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: 1 }),
      );
      expect(context.octokit.rest.issues.deleteComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: 3 }),
      );
    });

    it('should not delete the comment it just created when ids differ in representation', async () => {
      // GitHub comment ids are typed `number | bigint`, and `1n !== 1` is true in JavaScript. If the
      // freshly created comment is already visible in the listing (a real race) and the two responses
      // disagree on representation, a strict `!==` would mark it stale and delete it immediately.
      const existingComments = [
        { id: 1, body: `${PR_SUMMARY_MARKER}\nOld comment`, created_at: '2024-01-01' },
        { id: 4, body: `${PR_SUMMARY_MARKER}\nJust posted`, created_at: '2024-01-04' },
      ];

      stubOctokitReturnData('issues.createComment', {
        data: { id: 4n, html_url: 'https://github.com/org/repo/pull/1#issuecomment-4' },
      });
      stubOctokitReturnData('issues.listComments', { data: existingComments });

      await addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.deleteComment).toHaveBeenCalledTimes(1);
      expect(context.octokit.rest.issues.deleteComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: 1 }),
      );
      expect(context.octokit.rest.issues.deleteComment).not.toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: 4 }),
      );
    });

    it('should handle releases to delete when delete-legacy-tags is enabled', async () => {
      const mockReleasesToDeleteSingle: GitHubRelease[] = [
        {
          id: 456,
          title: 'legacy-release/v2.0.0',
          body: 'Release notes for deletion',
          tagName: 'legacy-release/v2.0.0',
        },
      ];

      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
      stubOctokitReturnData('issues.listComments', { data: [] });
      config.set({ deleteLegacyTags: true });

      await addReleasePlanComment([], mockReleasesToDeleteSingle, [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining(
            '**⚠️ The following release is no longer referenced by any source Terraform modules. It will be automatically deleted.**',
          ),
        }),
      );
      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('`legacy-release/v2.0.0`'),
        }),
      );
    });

    it('should handle multiple releases to delete with plural message', async () => {
      const mockReleasesToDeleteMultiple: GitHubRelease[] = [
        {
          id: 456,
          title: 'legacy-release1/v1.0.0',
          body: 'Release notes 1',
          tagName: 'legacy-release1/v1.0.0',
        },
        {
          id: 789,
          title: 'legacy-release2/v2.0.0',
          body: 'Release notes 2',
          tagName: 'legacy-release2/v2.0.0',
        },
      ];

      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
      stubOctokitReturnData('issues.listComments', { data: [] });
      config.set({ deleteLegacyTags: true });

      await addReleasePlanComment([], mockReleasesToDeleteMultiple, [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining(
            '**⚠️ The following releases are no longer referenced by any source Terraform modules. They will be automatically deleted.**',
          ),
        }),
      );
      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('`legacy-release1/v1.0.0`, `legacy-release2/v2.0.0`'),
        }),
      );
    });

    it('should handle both releases and tags to delete with proper spacing', async () => {
      const mockReleasesToDelete: GitHubRelease[] = [
        {
          id: 456,
          title: 'legacy-release/v1.0.0',
          body: 'Release notes',
          tagName: 'legacy-release/v1.0.0',
        },
      ];
      const mockTagsToDelete = ['legacy-tag/v2.0.0'];

      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
      stubOctokitReturnData('issues.listComments', { data: [] });
      config.set({ deleteLegacyTags: true });

      await addReleasePlanComment([], mockReleasesToDelete, mockTagsToDelete, { status: WIKI_STATUS.SUCCESS });

      const createCommentCalls = vi.mocked(context.octokit.rest.issues.createComment).mock.calls;
      expect(createCommentCalls.length).toBeGreaterThanOrEqual(1);

      // Get the comment body text from the first call
      const commentBody = createCommentCalls[0]?.[0]?.body as string;

      // Ensure both releases and tags sections are included
      expect(commentBody).toContain(
        '**⚠️ The following release is no longer referenced by any source Terraform modules. It will be automatically deleted.**',
      );
      expect(commentBody).toContain('`legacy-release/v1.0.0`');
      expect(commentBody).toContain(
        '**⚠️ The following tag is no longer referenced by any source Terraform modules. It will be automatically deleted.**',
      );
      expect(commentBody).toContain('`legacy-tag/v2.0.0`');

      // Verify there's proper spacing (empty line) between releases and tags sections
      const releaseIndex = commentBody.indexOf('- `legacy-release/v1.0.0`');
      const tagIndex = commentBody.indexOf('- `legacy-tag/v2.0.0`');
      const betweenContent = commentBody.substring(releaseIndex, tagIndex);
      expect(betweenContent).toContain('\n\n'); // Should contain double newline for spacing
    });

    it('should handle request errors gracefully', async () => {
      const errorMessage = 'Server error';
      const expectedErrorString = `Failed to create a comment on the pull request: ${errorMessage} - Ensure that the GitHub Actions workflow has the correct permissions to write comments. To grant the required permissions, update your workflow YAML file with the following block under "permissions":\n\npermissions:\n  pull-requests: write`;

      vi.mocked(context.octokit.rest.issues.createComment).mockRejectedValueOnce(
        new RequestError(errorMessage, 403, {
          request: { method: 'POST', url: '', headers: {} },
          response: { status: 403, url: '', headers: {}, data: {} },
        }),
      );

      await expect(addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS })).rejects.toThrow(
        expectedErrorString,
      );
    });

    it('should handle non-RequestError errors gracefully', async () => {
      const errorMessage = 'Generic error testing';
      const expectedErrorString = `Failed to create a comment on the pull request: ${errorMessage}`;

      vi.mocked(context.octokit.rest.issues.createComment).mockImplementationOnce(() => {
        throw errorMessage; // Throwing a string directly
      });

      try {
        await addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS });
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe(expectedErrorString);
        expect((error as Error).cause).not.toBeInstanceOf(RequestError);
      }

      vi.mocked(context.octokit.rest.issues.createComment).mockImplementationOnce(() => {
        throw new Error(errorMessage); // Throwing an Error object
      });

      try {
        await addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS });
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe(expectedErrorString);
        expect((error as Error).cause).toBeInstanceOf(Error);
      }
    });
  });

  describe('addReleasePlanComment() - hide-no-changes-pr-comment', () => {
    const changedModules: TerraformModule[] = [
      createMockTerraformModule({
        directory: '/module1',
        tags: ['module1/v1.0.0'],
        commits: [{ sha: 'abc123', message: 'feat: change', files: ['file1.tf'] }],
      }),
    ];

    const existingSummaryComment = {
      id: 99,
      node_id: 'MDEyOklzc3VlQ29tbWVudDk5',
      body: `${PR_SUMMARY_MARKER}\n# 📋 Release Plan\n\nPrevious plan`,
      created_at: '2024-01-01T00:00:00Z',
    };

    beforeEach(() => {
      context.useMockOctokit();
      vi.clearAllMocks();
      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });
    });

    it('posts nothing when flag is on, nothing to report, and no existing comment exists', async () => {
      config.set({ hideNoChangesPrComment: true });
      stubOctokitReturnData('issues.listComments', { data: [] });

      await addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.createComment).not.toHaveBeenCalled();
      expect(context.octokit.rest.issues.updateComment).not.toHaveBeenCalled();
      expect(context.octokit.graphql).not.toHaveBeenCalled();
      expect(info).toHaveBeenCalledWith(
        'Hide no-changes PR comment enabled and nothing to report. Skipping comment creation.',
      );
    });

    it('updates and minimizes the existing comment instead of recreating it', async () => {
      config.set({ hideNoChangesPrComment: true });
      stubOctokitReturnData('issues.listComments', { data: [existingSummaryComment] });

      await addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.createComment).not.toHaveBeenCalled();
      expect(context.octokit.rest.issues.updateComment).toHaveBeenCalledWith(
        expect.objectContaining({
          comment_id: existingSummaryComment.id,
          body: expect.stringContaining('No terraform modules updated in this pull request.'),
        }),
      );
      expect(context.octokit.graphql).toHaveBeenCalledWith(expect.any(String), { id: existingSummaryComment.node_id });
    });

    it('deletes older duplicate summary comments, keeping and minimizing the most recent', async () => {
      config.set({ hideNoChangesPrComment: true });
      const older = {
        id: 50,
        node_id: 'older-node',
        body: `${PR_SUMMARY_MARKER}\nold`,
        created_at: '2023-01-01T00:00:00Z',
      };
      stubOctokitReturnData('issues.listComments', { data: [older, existingSummaryComment] });

      await addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.updateComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: existingSummaryComment.id }),
      );
      expect(context.octokit.graphql).toHaveBeenCalledWith(expect.any(String), { id: existingSummaryComment.node_id });
      expect(context.octokit.rest.issues.deleteComment).toHaveBeenCalledTimes(1);
      expect(context.octokit.rest.issues.deleteComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: older.id }),
      );
    });

    it('posts a normal visible comment when cleanup is pending (nothing-to-report is false)', async () => {
      config.set({ hideNoChangesPrComment: true, deleteLegacyTags: true });
      stubOctokitReturnData('issues.listComments', { data: [] });

      await addReleasePlanComment([], [], ['legacy/v1.0.0'], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalled();
      expect(context.octokit.rest.issues.updateComment).not.toHaveBeenCalled();
      expect(context.octokit.graphql).not.toHaveBeenCalled();
    });

    it('posts a normal visible comment when the wiki check failed (nothing-to-report is false)', async () => {
      config.set({ hideNoChangesPrComment: true });
      stubOctokitReturnData('issues.listComments', { data: [] });

      await addReleasePlanComment([], [], [], { status: WIKI_STATUS.FAILURE_CHECKOUT, errorMessage: 'boom' });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalled();
      expect(context.octokit.rest.issues.updateComment).not.toHaveBeenCalled();
    });

    it('posts a normal delete+recreate comment when modules need a release (even with flag on)', async () => {
      config.set({ hideNoChangesPrComment: true });
      stubOctokitReturnData('issues.listComments', { data: [existingSummaryComment] });

      await addReleasePlanComment(changedModules, [], [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalled();
      expect(context.octokit.rest.issues.updateComment).not.toHaveBeenCalled();
      expect(context.octokit.graphql).not.toHaveBeenCalled();
      // The previous summary comment is removed (delete+recreate moves the comment to the bottom).
      expect(context.octokit.rest.issues.deleteComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: existingSummaryComment.id }),
      );
    });

    it('posts a normal visible "no changes" comment when the flag is off (default behavior)', async () => {
      config.set({ hideNoChangesPrComment: false });
      stubOctokitReturnData('issues.listComments', { data: [] });

      await addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('No terraform modules updated in this pull request.'),
        }),
      );
      expect(context.octokit.rest.issues.updateComment).not.toHaveBeenCalled();
    });

    it('is non-fatal when update and minimize fail with Error objects', async () => {
      config.set({ hideNoChangesPrComment: true });
      stubOctokitReturnData('issues.listComments', { data: [existingSummaryComment] });
      vi.mocked(context.octokit.rest.issues.updateComment).mockRejectedValueOnce(new Error('update failed'));
      vi.mocked(context.octokit.graphql).mockRejectedValueOnce(new Error('minimize failed'));

      await expect(addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS })).resolves.toBeUndefined();

      // Both steps are attempted (independent try/catch) and neither failure is fatal.
      expect(warning).toHaveBeenCalledWith('Failed to update release plan comment 99: update failed');
      expect(warning).toHaveBeenCalledWith('Failed to minimize release plan comment 99: minimize failed');
      expect(context.octokit.rest.issues.createComment).not.toHaveBeenCalled();
    });

    it('is non-fatal when update and minimize fail with non-Error values', async () => {
      config.set({ hideNoChangesPrComment: true });
      stubOctokitReturnData('issues.listComments', { data: [existingSummaryComment] });
      vi.mocked(context.octokit.rest.issues.updateComment).mockRejectedValueOnce('update boom');
      vi.mocked(context.octokit.graphql).mockRejectedValueOnce('minimize boom');

      await expect(addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS })).resolves.toBeUndefined();

      // Non-Error rejections are coerced via String(error).
      expect(warning).toHaveBeenCalledWith('Failed to update release plan comment 99: update boom');
      expect(warning).toHaveBeenCalledWith('Failed to minimize release plan comment 99: minimize boom');
    });
  });

  describe('addPostReleaseComment()', () => {
    const releasedModules: TerraformModule[] = [
      createMockTerraformModule({
        directory: '/module1',
        releases: [
          {
            id: 1,
            title: 'v1.0.0',
            body: 'Release notes for v1.0.0',
            tagName: 'module1/v1.0.0',
          },
        ],
      }),
      createMockTerraformModule({
        directory: '/module2',
        releases: [
          {
            id: 2,
            title: 'v2.0.0',
            body: 'Release notes for v2.0.0',
            tagName: 'module2/v2.0.0',
          },
        ],
      }),
    ];

    const releasedOutcomes: ReleaseOutcome[] = releasedModules.map((module) => createMockReleaseOutcome(module));

    beforeEach(() => {
      context.useMockOctokit();
      vi.clearAllMocks();
    });

    it('should skip comment creation when no modules are updated', async () => {
      await addPostReleaseComment([]);

      expect(context.octokit.rest.issues.createComment).not.toHaveBeenCalled();
      expect(info).toHaveBeenCalledWith('No released modules. Skipping post release PR comment.');
    });

    it('should create comment with release details', async () => {
      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });

      await addPostReleaseComment(releasedOutcomes);

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining(PR_RELEASE_COMMENT_MARKER),
        }),
      );
      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('v1.0.0'),
        }),
      );
      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('v2.0.0'),
        }),
      );
    });

    it('should include wiki links when wiki is enabled', async () => {
      config.set({ disableWiki: false });
      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });

      await addPostReleaseComment(releasedOutcomes);

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('Wiki/Usage'),
        }),
      );
    });

    it('should exclude wiki links when wiki is disabled', async () => {
      config.set({ disableWiki: true });
      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });

      await addPostReleaseComment(releasedOutcomes);

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.not.stringContaining('Wiki/Usage'),
        }),
      );
    });

    it('should exclude branding when disabled', async () => {
      config.set({ disableBranding: true });
      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });

      await addPostReleaseComment(releasedOutcomes);

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.not.stringContaining(BRANDING_COMMENT),
        }),
      );
    });

    it('should include branding when not disabled', async () => {
      config.set({ disableBranding: false });
      stubOctokitReturnData('issues.createComment', {
        data: { id: 1, html_url: 'https://github.com/org/repo/pull/1#issuecomment-1' },
      });

      await addPostReleaseComment(releasedOutcomes);

      expect(context.octokit.rest.issues.createComment).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining(BRANDING_COMMENT),
        }),
      );
    });

    it('should handle 403 error gracefully', async () => {
      const errorMessage = 'Resource not accessible by integration';
      vi.mocked(context.octokit.rest.issues.createComment).mockRejectedValueOnce(
        new RequestError(errorMessage, 403, {
          request: { method: 'GET', url: '', headers: {} },
          response: { status: 403, url: '', headers: {}, data: {} },
        }),
      );

      await expect(addPostReleaseComment(releasedOutcomes)).rejects.toThrow(
        'Failed to create a comment on the pull request',
      );
    });

    it('should handle request errors gracefully', async () => {
      const errorMessage = 'Server error';
      const expectedErrorString = `Failed to create a comment on the pull request: ${errorMessage}`;

      vi.mocked(context.octokit.rest.issues.createComment).mockImplementationOnce(() => {
        throw errorMessage; // Throwing a string directly
      });

      try {
        await addPostReleaseComment(releasedOutcomes);
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe(expectedErrorString);
        expect((error as Error).cause).not.toBeInstanceOf(RequestError);
      }

      vi.mocked(context.octokit.rest.issues.createComment).mockImplementationOnce(() => {
        throw new Error(errorMessage); // Throwing a string directly
      });

      try {
        await addPostReleaseComment(releasedOutcomes);
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe(expectedErrorString);
        expect((error as Error).cause).not.toBeInstanceOf(RequestError);
      }
    });

    it('updates the existing post-release comment in place on a re-run instead of creating a duplicate', async () => {
      config.set({ disableWiki: false, disableBranding: false });
      stubOctokitReturnData('issues.listComments', {
        data: [{ id: 77, body: `${PR_RELEASE_COMMENT_MARKER}\nstale body` }],
      });

      await addPostReleaseComment(releasedOutcomes);

      expect(context.octokit.rest.issues.updateComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: 77, body: expect.stringContaining(PR_RELEASE_COMMENT_MARKER) }),
      );
      expect(context.octokit.rest.issues.createComment).not.toHaveBeenCalled();
    });

    it('is a no-op (no create, no edit) when the existing comment already matches', async () => {
      config.set({ disableWiki: false, disableBranding: false });

      // First run creates the comment; capture the exact body it produced.
      stubOctokitReturnData('issues.createComment', { data: { id: 100, html_url: 'https://x/#100' } });
      await addPostReleaseComment(releasedOutcomes);
      const createdBody = vi.mocked(context.octokit.rest.issues.createComment).mock.calls[0][0]?.body ?? '';

      // Re-run with an identical existing comment -> nothing to do.
      stubOctokitReturnData('issues.listComments', { data: [{ id: 100, body: createdBody }] });
      vi.mocked(context.octokit.rest.issues.createComment).mockClear();
      vi.mocked(context.octokit.rest.issues.updateComment).mockClear();

      await addPostReleaseComment(releasedOutcomes);

      expect(context.octokit.rest.issues.createComment).not.toHaveBeenCalled();
      expect(context.octokit.rest.issues.updateComment).not.toHaveBeenCalled();
    });

    it('consolidates duplicate post-release comments, updating the most recent and deleting the rest', async () => {
      config.set({ disableWiki: false, disableBranding: false });
      stubOctokitReturnData('issues.listComments', {
        data: [
          { id: 5, body: `${PR_RELEASE_COMMENT_MARKER}\nfirst` },
          { id: 9, body: `${PR_RELEASE_COMMENT_MARKER}\nsecond` },
        ],
      });

      await addPostReleaseComment(releasedOutcomes);

      expect(context.octokit.rest.issues.updateComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: 9 }),
      );
      expect(context.octokit.rest.issues.deleteComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: 5 }),
      );
      expect(context.octokit.rest.issues.createComment).not.toHaveBeenCalled();
    });

    it('warns and continues when deleting a duplicate post-release comment fails', async () => {
      config.set({ disableWiki: false, disableBranding: false });
      stubOctokitReturnData('issues.listComments', {
        data: [
          { id: 5, body: `${PR_RELEASE_COMMENT_MARKER}\nfirst` },
          { id: 9, body: `${PR_RELEASE_COMMENT_MARKER}\nsecond` },
        ],
      });
      // Error branch (error.message): deletion failure during consolidation is best-effort and must not fail the merge.
      vi.mocked(context.octokit.rest.issues.deleteComment).mockRejectedValueOnce(
        new RequestError('delete boom', 500, {
          request: { method: 'GET', url: '', headers: {} },
          response: { status: 500, url: '', headers: {}, data: {} },
        }),
      );
      await expect(addPostReleaseComment(releasedOutcomes)).resolves.toBeUndefined();

      // Non-Error branch (String(error)).
      vi.mocked(context.octokit.rest.issues.deleteComment).mockRejectedValueOnce('delete failure string');
      await expect(addPostReleaseComment(releasedOutcomes)).resolves.toBeUndefined();

      expect(context.octokit.rest.issues.updateComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: 9 }),
      );
      expect(context.octokit.rest.issues.deleteComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: 5 }),
      );
      expect(warning).toHaveBeenCalled();
    });

    it('reports the release attributed to THIS pull request, not the module’s highest release', async () => {
      // A later pull request has since bumped this module to v1.2.0. Reporting `releases[0]` would
      // rewrite this pull request's own comment to cite that other release — and would keep doing so on
      // every re-run, because the body would never converge.
      const module = createMockTerraformModule({
        directory: '/module-shared',
        releases: [
          { id: 22, title: 'module-shared/v1.2.0', body: 'other PR notes', tagName: 'module-shared/v1.2.0' },
          { id: 11, title: 'module-shared/v1.1.0', body: 'our notes', tagName: 'module-shared/v1.1.0' },
        ],
      });
      // Sanity check: the module's highest release really is the other pull request's.
      expect(module.releases[0].tagName).toBe('module-shared/v1.2.0');

      stubOctokitReturnData('issues.createComment', { data: { id: 1, html_url: 'https://x/#1' } });

      await addPostReleaseComment([
        createMockReleaseOutcome(module, {
          action: 'skipped',
          release: { id: 11, title: 'module-shared/v1.1.0', body: 'our notes', tagName: 'module-shared/v1.1.0' },
        }),
      ]);

      const body = vi.mocked(context.octokit.rest.issues.createComment).mock.calls[0][0]?.body ?? '';
      expect(body).toContain('module-shared/v1.1.0');
      expect(body).not.toContain('module-shared/v1.2.0');
    });

    it('falls back to creating a comment (and warns) when listing existing comments fails', async () => {
      stubOctokitReturnData('issues.createComment', { data: { id: 1, html_url: 'https://x/#1' } });

      // Error branch (error.message)
      vi.mocked(context.octokit.rest.issues.listComments).mockRejectedValueOnce(
        new RequestError('list boom', 500, {
          request: { method: 'GET', url: '', headers: {} },
          response: { status: 500, url: '', headers: {}, data: {} },
        }),
      );
      await addPostReleaseComment(releasedOutcomes);

      // Non-Error branch (String(error))
      vi.mocked(context.octokit.rest.issues.listComments).mockRejectedValueOnce('list failure string');
      await addPostReleaseComment(releasedOutcomes);

      expect(warning).toHaveBeenCalled();
      expect(context.octokit.rest.issues.createComment).toHaveBeenCalled();
    });
  });

  describe('pull request comment pagination', () => {
    beforeEach(() => {
      context.useMockOctokit();
      vi.clearAllMocks();
    });

    /** Builds `count` filler comments with an optional marked comment injected at `markedIndex`. */
    const buildComments = (count: number, markedIndex: number, marker: string) =>
      Array.from({ length: count }, (_, i) => ({
        id: i + 1,
        node_id: `node-${i + 1}`,
        body: i === markedIndex ? `${marker}\nmarked` : `filler comment ${i + 1}`,
        created_at: '2026-01-01T00:00:00Z',
      }));

    it('requests 100 comments per page rather than the API default of 30', async () => {
      stubOctokitReturnData('issues.listComments', { data: buildComments(5, 0, LEGACY_PR_RELEASE_COMMENT_MARKER) });

      await hasLegacyPostReleaseComment();

      expect(context.octokit.rest.issues.listComments).toHaveBeenCalledWith(expect.objectContaining({ per_page: 100 }));
    });

    it('tolerates comments with a null body', async () => {
      // The REST API returns `body: null` for some comments (e.g. those with only an attachment). The
      // generated Octokit types model it as `string | undefined`, so the cast is needed to reproduce
      // what the API actually sends.
      stubOctokitReturnData('issues.listComments', {
        data: [
          { id: 1, node_id: 'n1', body: null as unknown as string, created_at: '2026-01-01T00:00:00Z' },
          { id: 2, node_id: 'n2', body: LEGACY_PR_RELEASE_COMMENT_MARKER, created_at: '2026-01-01T00:00:00Z' },
        ],
      });

      await expect(hasLegacyPostReleaseComment()).resolves.toBe(true);
    });

    it('finds a legacy marker that lives beyond the first page', async () => {
      // 250 comments: the legacy marker sits on page 3. An unpaginated read would miss it and the
      // legacy pull request would double-release.
      stubOctokitReturnData('issues.listComments', { data: buildComments(250, 240, LEGACY_PR_RELEASE_COMMENT_MARKER) });

      await expect(hasLegacyPostReleaseComment()).resolves.toBe(true);
    });

    it('prunes an older release plan comment that lives beyond the first page', async () => {
      // Regression: addReleasePlanComment used to read only the first page, so on a busy pull request
      // stale Release Plan comments accumulated forever.
      stubOctokitReturnData('issues.listComments', { data: buildComments(150, 10, PR_SUMMARY_MARKER) });
      stubOctokitReturnData('issues.createComment', {
        data: { id: 9999, html_url: 'https://x/#9999' },
      });

      await addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.deleteComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: 11 }),
      );
    });

    it('minimizes an existing release plan comment found beyond the first page', async () => {
      config.set({ hideNoChangesPrComment: true });
      stubOctokitReturnData('issues.listComments', { data: buildComments(150, 120, PR_SUMMARY_MARKER) });

      await addReleasePlanComment([], [], [], { status: WIKI_STATUS.SUCCESS });

      expect(context.octokit.rest.issues.updateComment).toHaveBeenCalledWith(
        expect.objectContaining({ comment_id: 121 }),
      );
      expect(context.octokit.graphql).toHaveBeenCalledWith(expect.anything(), { id: 'node-121' });
      expect(context.octokit.rest.issues.createComment).not.toHaveBeenCalled();
    });
  });
});
