import { scenario } from '@/tests/e2e/harness/sandbox-repo';
import { renderMainTf } from '@/tests/e2e/harness/terraform';
import { describe, expect } from 'vitest';

/**
 * Shows that the action works on a Windows runner at all. There it uses other builds of Git and terraform-docs, installs
 * with PowerShell, and gets paths with backslashes, which one release with its wiki page covers.
 *
 * Do not add to it. Windows runners are slower, and what does not depend on the system is tested on Linux, where all
 * other scenarios run.
 */
describe('windows runner', () => {
  scenario(
    'releases a module and publishes its wiki page',
    {
      slug: 'windows',
      runsOn: 'windows-latest',
      wiki: true,
      files: { 'modules/aws/vpc/main.tf': renderMainTf('vpc', 'vpc') },
    },
    async (repo) => {
      const pullRequest = await repo.openPullRequest({
        branch: 'vpc-name',
        title: 'feat: add a name to the VPC',
        changes: {
          'modules/aws/vpc/variables.tf':
            'variable "name" {\n  type        = string\n  description = "Name of the VPC"\n}\n',
        },
      });
      await repo.waitForRun(pullRequest, 'opened');
      // The check of the wiki has installed terraform-docs and run it
      expect((await repo.getReleasePlanComment(pullRequest)).body).toContain('✅ Enabled');

      await repo.merge(pullRequest);
      await repo.waitForRun(pullRequest, 'closed');
      expect(await repo.listReleases()).toEqual(['modules/aws/vpc/v1.0.0']);
      expect(await repo.listTagFiles('modules/aws/vpc/v1.0.0')).toEqual(['main.tf', 'variables.tf']);
      const { files } = await repo.readWiki();
      expect(Object.keys(files).toSorted()).toEqual(['Home.md', '_Footer.md', '_Sidebar.md', 'modules∕aws∕vpc.md']);
      expect(files['modules∕aws∕vpc.md']).toContain('| Name of the VPC | `string` | n/a | yes |');
    },
  );
});
