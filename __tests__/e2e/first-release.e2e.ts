import { scenario } from '@/tests/e2e/harness/sandbox-repo';
import { renderMainTf } from '@/tests/e2e/harness/terraform';
import { describe, expect } from 'vitest';

describe('first release', () => {
  scenario(
    'releases every module on the first merge, then only the module that changed',
    {
      slug: 'first-release',
      files: {
        'modules/kms/main.tf': renderMainTf('key', 'kms'),
        'modules/vpc-endpoint/main.tf': renderMainTf('endpoint', 'vpc-endpoint'),
      },
      inputs: { 'disable-wiki': true },
    },
    async (repo) => {
      const kmsPath = `${repo.workspace}/modules/kms`;
      const vpcEndpointPath = `${repo.workspace}/modules/vpc-endpoint`;
      const allModules = {
        'all-module-names': ['modules/kms', 'modules/vpc-endpoint'],
        'all-module-paths': [kmsPath, vpcEndpointPath],
      };

      // No module has a tag yet, so the first pull request plans an initial release of each
      const feature = await repo.openPullRequest({
        branch: 'feat-key-rotation',
        title: 'feat: add key rotation',
        changes: {
          'modules/kms/variables.tf': 'variable "enable_key_rotation" {\n  type    = bool\n  default = true\n}\n',
        },
      });
      const neverReleased = {
        ...allModules,
        'changed-module-names': ['modules/kms', 'modules/vpc-endpoint'],
        'changed-module-paths': [kmsPath, vpcEndpointPath],
        'all-modules-map': {
          'modules/kms': { path: kmsPath, latestTag: null, latestTagVersion: null },
          'modules/vpc-endpoint': { path: vpcEndpointPath, latestTag: null, latestTagVersion: null },
        },
      };
      const kmsV100 = { path: kmsPath, latestTag: null, releaseTag: 'modules/kms/v1.0.0', releaseType: 'patch' };
      const vpcEndpointV100 = {
        path: vpcEndpointPath,
        latestTag: null,
        releaseTag: 'modules/vpc-endpoint/v1.0.0',
        releaseType: 'patch',
      };
      expect(await repo.waitForRun(feature, 'opened')).toEqual({
        ...neverReleased,
        'changed-modules-map': { 'modules/kms': kmsV100, 'modules/vpc-endpoint': vpcEndpointV100 },
      });
      expect(await repo.getReleasePlan(feature)).toEqual([
        {
          module: 'modules/kms',
          type: 'patch',
          latestVersion: '',
          newVersion: 'v1.0.0',
          reasons: ['🆕 Initial Release', '📝 Changed Files'],
        },
        {
          module: 'modules/vpc-endpoint',
          type: 'patch',
          latestVersion: '',
          newVersion: 'v1.0.0',
          reasons: ['🆕 Initial Release'],
        },
      ]);

      await repo.merge(feature);
      // After the merge, the outputs also tell what the action did
      expect(await repo.waitForRun(feature, 'closed')).toEqual({
        ...neverReleased,
        'changed-modules-map': {
          'modules/kms': { ...kmsV100, action: 'created' },
          'modules/vpc-endpoint': { ...vpcEndpointV100, action: 'created' },
        },
      });
      const firstReleases = ['modules/kms/v1.0.0', 'modules/vpc-endpoint/v1.0.0'];
      expect(await repo.listTags()).toEqual(firstReleases);
      expect(await repo.listReleases()).toEqual(firstReleases);
      expect(await repo.getReleaseComment(feature)).toEqual(firstReleases);
      // A tag holds its module alone, at the root
      expect(await repo.listTagFiles('modules/kms/v1.0.0')).toEqual(['main.tf', 'variables.tf']);
      expect((await repo.getReleases())['modules/kms/v1.0.0']).toEqual({
        name: 'modules/kms/v1.0.0',
        body: expect.stringContaining(
          `[PR #${feature.number}](${repo.url}/pull/${feature.number})** - ${feature.title}`,
        ),
        prerelease: false,
      });

      // A fix to one module releases that module alone, as a patch
      const fix = await repo.openPullRequest({
        branch: 'fix-key-input',
        title: 'fix: name the key input',
        changes: { 'modules/kms/main.tf': renderMainTf('key', 'kms-key') },
      });
      const releasedOnce = {
        ...allModules,
        'changed-module-names': ['modules/kms'],
        'changed-module-paths': [kmsPath],
        'all-modules-map': {
          'modules/kms': { path: kmsPath, latestTag: 'modules/kms/v1.0.0', latestTagVersion: 'v1.0.0' },
          'modules/vpc-endpoint': {
            path: vpcEndpointPath,
            latestTag: 'modules/vpc-endpoint/v1.0.0',
            latestTagVersion: 'v1.0.0',
          },
        },
      };
      const kmsV101 = {
        path: kmsPath,
        latestTag: 'modules/kms/v1.0.0',
        releaseTag: 'modules/kms/v1.0.1',
        releaseType: 'patch',
      };
      expect(await repo.waitForRun(fix, 'opened')).toEqual({
        ...releasedOnce,
        'changed-modules-map': { 'modules/kms': kmsV101 },
      });
      expect(await repo.getReleasePlan(fix)).toEqual([
        {
          module: 'modules/kms',
          type: 'patch',
          latestVersion: 'v1.0.0',
          newVersion: 'v1.0.1',
          reasons: ['📝 Changed Files'],
        },
      ]);

      await repo.merge(fix);
      expect(await repo.waitForRun(fix, 'closed')).toEqual({
        ...releasedOnce,
        'changed-modules-map': { 'modules/kms': { ...kmsV101, action: 'created' } },
      });
      expect(await repo.listTags()).toEqual([
        'modules/kms/v1.0.0',
        'modules/kms/v1.0.1',
        'modules/vpc-endpoint/v1.0.0',
      ]);
      expect(await repo.getReleaseComment(fix)).toEqual(['modules/kms/v1.0.1']);
    },
  );
});
