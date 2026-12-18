import { scenario } from '@/tests/e2e/harness/sandbox-repo';
import { renderMainTf } from '@/tests/e2e/harness/terraform';
import type { ActionInputs } from '@/tests/e2e/harness/workflow';
import { describe, expect } from 'vitest';

const INPUTS: ActionInputs = {
  'analyze-pr-title': true,
  'default-first-tag': 'v0.1.0',
  'delete-legacy-tags': false,
  'disable-wiki': true,
  'module-asset-exclude-patterns': '*.md,examples/**',
  'module-change-exclude-patterns': '*.txt',
  'module-path-ignore': 'modules/zoo,**/examples/**',
  'pre-release': true,
  'tag-directory-separator': '-',
  'use-version-prefix': false,
};

describe('inputs', () => {
  scenario(
    'the tag format, release level, file filters, and later the modules directory reach the tags and releases',
    {
      slug: 'inputs',
      files: {
        'modules/kms/main.tf': renderMainTf('key', 'kms'),
        'modules/kms/examples/basic/main.tf': renderMainTf('example', 'kms'),
        'modules/kms/README.md': '# KMS\n',
        'modules/s3/main.tf': renderMainTf('bucket', 's3'),
        'modules/vpc-endpoint/main.tf': renderMainTf('endpoint', 'vpc-endpoint'),
        'modules/zoo/main.tf': renderMainTf('zoo', 'zoo'),
      },
      inputs: INPUTS,
      // Releases from before the tag format changed, and a tag that belongs to no module
      tags: ['modules/kms/v1.2.3', 'modules/s3/v1.0.0', 'cli-v9.0.0'],
    },
    async (repo) => {
      const kmsPath = `${repo.workspace}/modules/kms`;
      const s3Path = `${repo.workspace}/modules/s3`;
      const vpcEndpointPath = `${repo.workspace}/modules/vpc-endpoint`;

      // The title asks for a major release, the commit only for a patch. Nothing that changed in s3 counts
      const pullRequest = await repo.openPullRequest({
        branch: 'rename-key',
        title: 'feat!: rename the key',
        message: 'fix: rename the key',
        changes: {
          'modules/kms/main.tf': renderMainTf('main', 'kms'),
          'modules/s3/notes.txt': 'Not part of the module\n',
        },
      });
      const expected = {
        'changed-module-names': ['modules-kms', 'modules-vpc-endpoint'],
        'changed-module-paths': [kmsPath, vpcEndpointPath],
        'all-module-names': ['modules-kms', 'modules-s3', 'modules-vpc-endpoint'],
        'all-module-paths': [kmsPath, s3Path, vpcEndpointPath],
        'all-modules-map': {
          'modules-kms': { path: kmsPath, latestTag: 'modules/kms/v1.2.3', latestTagVersion: 'v1.2.3' },
          'modules-s3': { path: s3Path, latestTag: 'modules/s3/v1.0.0', latestTagVersion: 'v1.0.0' },
          'modules-vpc-endpoint': { path: vpcEndpointPath, latestTag: null, latestTagVersion: null },
        },
      };
      const kms = {
        path: kmsPath,
        latestTag: 'modules/kms/v1.2.3',
        releaseTag: 'modules-kms-2.0.0',
        releaseType: 'major',
      };
      const vpcEndpoint = {
        path: vpcEndpointPath,
        latestTag: null,
        releaseTag: 'modules-vpc-endpoint-0.1.0',
        releaseType: 'patch',
      };
      expect(await repo.waitForRun(pullRequest, 'opened')).toEqual({
        ...expected,
        'changed-modules-map': { 'modules-kms': kms, 'modules-vpc-endpoint': vpcEndpoint },
      });

      await repo.merge(pullRequest);
      expect(await repo.waitForRun(pullRequest, 'closed')).toEqual({
        ...expected,
        'changed-modules-map': {
          'modules-kms': { ...kms, action: 'created' },
          'modules-vpc-endpoint': { ...vpcEndpoint, action: 'created' },
        },
      });
      expect(await repo.listTags()).toEqual(
        [
          'cli-v9.0.0',
          'modules-kms-2.0.0',
          'modules-vpc-endpoint-0.1.0',
          'modules/kms/v1.2.3',
          'modules/s3/v1.0.0',
        ].toSorted((a, b) => a.localeCompare(b)),
      );
      expect(await repo.getReleases()).toMatchObject({
        'modules-kms-2.0.0': { prerelease: true },
        'modules-vpc-endpoint-0.1.0': { prerelease: true },
      });
      expect(await repo.listTagFiles('modules-kms-2.0.0')).toEqual(['main.tf']);

      // Later, a pull request sets modules-directory and turns the cleanup on. The tags so far, in both formats, still
      // belong to their modules: the version of kms goes on, and only the tag of no module is deleted
      const shortNames = await repo.openPullRequest({
        branch: 'modules-directory',
        title: 'feat: rotate the key',
        changes: {
          ...repo.renderWorkflowChange({
            inputs: { ...INPUTS, 'delete-legacy-tags': true, 'modules-directory': 'modules' },
          }),
          'modules/kms/main.tf': renderMainTf('main', 'kms-rotated'),
          'environments/prod/main.tf': renderMainTf('prod', 'not-a-module'),
        },
      });
      await repo.waitForRun(shortNames, 'opened');
      await repo.merge(shortNames);
      expect((await repo.waitForRun(shortNames, 'closed'))['changed-modules-map']).toEqual({
        kms: {
          path: kmsPath,
          latestTag: 'modules-kms-2.0.0',
          releaseTag: 'kms-2.1.0',
          releaseType: 'minor',
          action: 'created',
        },
      });
      const releases = ['kms-2.1.0', 'modules-kms-2.0.0', 'modules-vpc-endpoint-0.1.0'];
      expect(await repo.listReleases()).toEqual(releases);
      expect(await repo.listTags()).toEqual(
        [...releases, 'modules/kms/v1.2.3', 'modules/s3/v1.0.0'].toSorted((a, b) => a.localeCompare(b)),
      );
    },
  );
});
