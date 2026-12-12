import { randomUUID } from 'node:crypto';
import { scenario } from '@/tests/e2e/harness/sandbox-repo';
import { mainTf } from '@/tests/e2e/harness/terraform';
import { describe, expect } from 'vitest';

/** A variables.tf with one variable, whose description terraform-docs puts on the module's wiki page. */
const variablesTf = (description: string) =>
  `variable "bucket" {\n  type        = string\n  description = "${description}"\n}\n`;

describe('wiki', () => {
  // The wikis outlive the run, so something has to tell this run's pages from those of an earlier one
  const description = `Name of the bucket (${randomUUID()})`;
  const bucketPage = 'modules∕aws∕s3‒bucket.md';
  const sharedPages = ['Home.md', '_Footer.md', '_Sidebar.md'];

  scenario(
    'publishes a page per module with its docs and changelog, and drops the page of a removed module',
    {
      slug: 'wiki',
      wiki: true,
      files: {
        // For running terraform-docs over the whole repository by hand. The action documents one module at a time, and
        // such a config once made that fail for every module (#588)
        '.terraform-docs.yml': [
          'formatter: markdown document',
          'recursive:',
          '  enabled: true',
          '  path: .',
          'output:',
          '  file: README.md',
          '  mode: inject',
          'settings:',
          '  anchor: false',
          '',
        ].join('\n'),
        'modules/aws/s3-bucket/main.tf': mainTf('bucket', 's3-bucket'),
        'modules/aws/s3-bucket/variables.tf': variablesTf(description),
        'modules/kms/main.tf': mainTf('key', 'kms'),
      },
      inputs: { 'module-ref-mode': 'sha', 'use-ssh-source-format': true, 'wiki-sidebar-changelog-max': 1 },
    },
    async (repo) => {
      const first = await repo.openPullRequest({
        branch: 'change-key',
        title: 'fix: name the key input',
        changes: { 'modules/kms/main.tf': mainTf('key', 'kms-key') },
      });
      await repo.waitForRun(first, 'opened');
      expect((await repo.getReleasePlanComment(first)).body).toContain('✅ Enabled');

      await repo.merge(first);
      await repo.waitForRun(first, 'closed');
      const initial = await repo.readWiki();
      expect(initial.lastCommit).toBe(`PR #${first.number} - ${first.title}`);
      expect(Object.keys(initial.files).toSorted()).toEqual([...sharedPages, bucketPage, 'modules∕kms.md'].toSorted());
      expect(initial.files['Home.md']).toMatch(/\| \[modules\/aws\/s3-bucket]\([^)]+\) \| v1\.0\.0 \|/);
      const firstSha = await repo.getTagSha('modules/aws/s3-bucket/v1.0.0');
      expect(initial.files[bucketPage]).toContain(
        `git::ssh://git@github.com/${repo.owner}/${repo.name}.git?ref=${firstSha}`,
      );
      // Always a table, whatever formatter the config names; its other settings count, such as no anchors
      expect(initial.files[bucketPage]).toMatch(/\| bucket \| Name of the bucket [^|]+\| `string` \| n\/a \| yes \|/);
      expect(initial.files[bucketPage]).toContain(description);

      const second = await repo.openPullRequest({
        branch: 'bucket-tags',
        title: 'feat: add tags to the bucket',
        changes: { 'modules/aws/s3-bucket/tags.tf': mainTf('tags', 'tags'), 'modules/kms/main.tf': null },
      });
      await repo.waitForRun(second, 'opened');
      await repo.merge(second);
      await repo.waitForRun(second, 'closed');
      const updated = await repo.readWiki();
      expect(updated.lastCommit).toBe(`PR #${second.number} - ${second.title}`);
      expect(Object.keys(updated.files).toSorted()).toEqual([...sharedPages, bucketPage].toSorted());
      // The page has the whole changelog, the sidebar only as much as the input allows
      expect(updated.files[bucketPage].match(/^## `v[^`]+`/gm)).toEqual(['## `v1.1.0`', '## `v1.0.0`']);
      expect(updated.files['_Sidebar.md']).toContain('v1.1.0');
      expect(updated.files['_Sidebar.md']).not.toContain('v1.0.0');
    },
  );

  scenario(
    'explains in the release plan that the wiki is not initialized, and fails the run',
    { slug: 'no-wiki', files: { 'modules/kms/main.tf': mainTf('key', 'kms') } },
    async (repo) => {
      const pullRequest = await repo.openPullRequest({
        branch: 'change-key',
        title: 'fix: name the key input',
        changes: { 'modules/kms/main.tf': mainTf('key', 'kms-key') },
      });
      await repo.waitForFailedRun(pullRequest, 'opened');

      const { body } = await repo.getReleasePlanComment(pullRequest);
      expect(body).toContain('**⚠️ Failed to checkout wiki:**');
      expect(body).toContain('**Ensure the Wiki is initialized**');
      // The plan itself is still there
      expect(await repo.getReleasePlan(pullRequest)).toHaveLength(1);
    },
  );
});
