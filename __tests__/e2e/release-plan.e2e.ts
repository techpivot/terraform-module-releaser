import { scenario } from '@/tests/e2e/harness/sandbox-repo';
import { renderMainTf } from '@/tests/e2e/harness/terraform';
import { describe, expect } from 'vitest';

describe('release plan', () => {
  scenario(
    'follows a pull request through pushes, close, and reopen in a single comment, and releases nothing without a merge',
    {
      slug: 'release-plan',
      files: { 'modules/kms/main.tf': renderMainTf('key', 'kms') },
      inputs: { 'disable-wiki': true, 'hide-no-changes-pr-comment': true },
      tags: ['modules/kms/v1.0.0'],
    },
    async (repo) => {
      const plan = (type: string, newVersion: string) => [
        { module: 'modules/kms', type, latestVersion: 'v1.0.0', newVersion, reasons: ['📝 Changed Files'] },
      ];

      const opened = await repo.openPullRequest({
        branch: 'change-key',
        title: 'Change the key',
        message: 'fix: name the key input',
        changes: { 'modules/kms/main.tf': renderMainTf('key', 'kms-key') },
      });
      await repo.waitForRun(opened, 'opened');
      expect(await repo.getReleasePlan(opened)).toEqual(plan('patch', 'v1.0.1'));

      const withFeature = await repo.pushCommit(opened, 'feat: add key rotation', {
        'modules/kms/rotation.tf': renderMainTf('rotation', 'yearly'),
      });
      await repo.waitForRun(withFeature, 'synchronize');
      expect(await repo.getReleasePlan(withFeature)).toEqual(plan('minor', 'v1.1.0'));
      expect((await repo.getReleasePlanComment(withFeature)).isMinimized).toBe(false);

      await repo.close(withFeature);
      await repo.waitForRun(withFeature, 'closed');
      expect(await repo.listTags()).toEqual(['modules/kms/v1.0.0']);
      expect(await repo.listReleases()).toEqual([]);

      await repo.reopen(withFeature);
      await repo.waitForRun(withFeature, 'reopened');
      expect(await repo.getReleasePlan(withFeature)).toEqual(plan('minor', 'v1.1.0'));

      // With nothing left to release, the comment is updated and minimized
      const undone = await repo.pushCommit(withFeature, 'fix: undo everything', {
        'modules/kms/main.tf': renderMainTf('key', 'kms'),
        'modules/kms/rotation.tf': null,
      });
      expect(await repo.waitForRun(undone, 'synchronize')).toMatchObject({ 'changed-module-names': [] });
      expect(await repo.getReleasePlan(undone)).toEqual([]);
      expect((await repo.getReleasePlanComment(undone)).isMinimized).toBe(true);
    },
  );

  scenario(
    'tells in the log which permission is missing when the token can only read',
    {
      slug: 'read-only-token',
      files: { 'modules/kms/main.tf': renderMainTf('key', 'kms') },
      inputs: { 'disable-wiki': true },
      permissions: 'read',
    },
    async (repo) => {
      const pullRequest = await repo.openPullRequest({
        branch: 'change-key',
        title: 'fix: name the key input',
        changes: { 'modules/kms/main.tf': renderMainTf('key', 'kms-key') },
      });

      expect(await repo.waitForFailedRun(pullRequest, 'opened')).toEqual([
        expect.stringContaining(
          'Ensure that the GitHub Actions workflow has the correct permissions to write comments',
        ),
      ]);
    },
  );
});
