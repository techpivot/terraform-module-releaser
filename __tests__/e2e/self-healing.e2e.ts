import { scenario } from '@/tests/e2e/harness/sandbox-repo';
import { renderMainTf } from '@/tests/e2e/harness/terraform';
import { describe, expect } from 'vitest';

describe('self-healing', () => {
  scenario(
    're-running a merged pull request restores what is missing and leaves everything else alone',
    {
      slug: 'self-healing',
      files: { 'modules/kms/main.tf': renderMainTf('key', 'kms') },
      inputs: { 'disable-wiki': true },
    },
    async (repo) => {
      const first = await repo.openPullRequest({
        branch: 'feat-key',
        title: 'feat: change the key',
        changes: { 'modules/kms/main.tf': renderMainTf('key', 'kms-key') },
      });
      await repo.waitForRun(first, 'opened');
      await repo.merge(first);
      await repo.waitForRun(first, 'closed');
      const tagSha = await repo.getTagSha('modules/kms/v1.0.0');

      // A release deleted by hand comes back for the same tag, not as a new version
      await repo.deleteRelease('modules/kms/v1.0.0');
      expect(await repo.listReleases()).toEqual([]);
      const recovered = await repo.rerun(first, 'closed');
      expect(recovered['changed-modules-map']['modules/kms']).toMatchObject({
        releaseTag: 'modules/kms/v1.0.0',
        action: 'recovered',
      });
      expect(await repo.listReleases()).toEqual(['modules/kms/v1.0.0']);
      expect(await repo.listTags()).toEqual(['modules/kms/v1.0.0']);
      expect(await repo.getTagSha('modules/kms/v1.0.0')).toBe(tagSha);
      expect(await repo.getReleaseComment(first)).toEqual(['modules/kms/v1.0.0']);

      // Once main has moved on, a re-run checks out a tree without the newer module, whose tag and release must survive
      const second = await repo.openPullRequest({
        branch: 'feat-vpc-endpoint',
        title: 'feat: add the VPC endpoint',
        changes: { 'modules/vpc-endpoint/main.tf': renderMainTf('endpoint', 'vpc-endpoint') },
      });
      await repo.waitForRun(second, 'opened');
      await repo.merge(second);
      await repo.waitForRun(second, 'closed');
      const stale = await repo.rerun(first, 'closed');
      expect(stale['all-module-names']).toEqual(['modules/kms']);
      expect(stale['changed-modules-map']['modules/kms']).toMatchObject({
        releaseTag: 'modules/kms/v1.0.0',
        action: 'skipped',
      });
      const everything = ['modules/kms/v1.0.0', 'modules/vpc-endpoint/v1.0.0'];
      expect(await repo.listTags()).toEqual(everything);
      expect(await repo.listReleases()).toEqual(everything);
    },
  );
});
