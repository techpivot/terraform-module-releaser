import { scenario } from '@/tests/e2e/harness/sandbox-repo';
import { renderMainTf } from '@/tests/e2e/harness/terraform';
import { describe, expect } from 'vitest';

describe('module removal', () => {
  scenario(
    'deletes the tags and releases of a removed module, after announcing it in the release plan',
    {
      slug: 'module-removal',
      files: {
        'modules/kms/main.tf': renderMainTf('key', 'kms'),
        'modules/vpc-endpoint/main.tf': renderMainTf('endpoint', 'vpc-endpoint'),
      },
      inputs: { 'disable-wiki': true },
    },
    async (repo) => {
      const release = await repo.openPullRequest({
        branch: 'feat-key',
        title: 'feat: change the key',
        changes: { 'modules/kms/main.tf': renderMainTf('key', 'kms-key') },
      });
      await repo.waitForRun(release, 'opened');
      await repo.merge(release);
      await repo.waitForRun(release, 'closed');
      const bothModules = ['modules/kms/v1.0.0', 'modules/vpc-endpoint/v1.0.0'];
      expect(await repo.listReleases()).toEqual(bothModules);

      const removal = await repo.openPullRequest({
        branch: 'remove-vpc-endpoint',
        title: 'feat!: remove the VPC endpoint',
        changes: { 'modules/vpc-endpoint/main.tf': null },
      });
      expect(await repo.waitForRun(removal, 'opened')).toMatchObject({
        'changed-module-names': [],
        'changed-modules-map': {},
        'all-module-names': ['modules/kms'],
      });
      const { body } = await repo.getReleasePlanComment(removal);
      expect(body).toContain('No terraform modules updated in this pull request.');
      expect(body).toMatch(/release is no longer referenced[^\n]*\n - `modules\/vpc-endpoint\/v1\.0\.0`/);
      expect(body).toMatch(/tag is no longer referenced[^\n]*\n - `modules\/vpc-endpoint\/v1\.0\.0`/);
      // Nothing is deleted before the merge
      expect(await repo.listTags()).toEqual(bothModules);

      await repo.merge(removal);
      await repo.waitForRun(removal, 'closed');
      expect(await repo.listTags()).toEqual(['modules/kms/v1.0.0']);
      expect(await repo.listReleases()).toEqual(['modules/kms/v1.0.0']);
    },
  );
});
