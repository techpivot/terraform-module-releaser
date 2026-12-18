import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '@/main';
import { config } from '@/mocks/config';
import { context } from '@/mocks/context';
import { type FakeRepoState, createFakeGit, createFakeRepo } from '@/tests/helpers/fake-github';
import { stubOctokitReturnData } from '@/tests/helpers/octokit';
import { createMockTags } from '@/tests/helpers/terraform-module';
import { buildPrMarker } from '@/utils/markers';
import { setFailed } from '@actions/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Sets `modules-directory` in a repository that already has releases, and runs the action several times.
 *
 * Which tags belong to a module decides both its next version and what the cleanup deletes, so a mistake here destroys
 * releases. That is why these tests run the real `run()` on real files, from the changed files GitHub lists to the tags
 * and releases that are left. Only GitHub and the git command are fakes.
 */

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, execFileSync: vi.fn() };
});
vi.mock('which', () => ({ default: vi.fn(async () => '/usr/bin/git') }));

describe('integration: modules-directory in a repository with releases', () => {
  let rootDir: string;
  let workspaceDir: string;

  /** Creates a module in each of these directories of the workspace. */
  const createModules = (...directories: string[]) => {
    for (const directory of directories) {
      mkdirSync(join(workspaceDir, directory), { recursive: true });
      writeFileSync(join(workspaceDir, directory, 'main.tf'), '');
    }
  };

  /** Creates a repository on GitHub that has a tag and a release with each of these names. */
  const createReleasedRepo = (...names: string[]): FakeRepoState => {
    const repo = createFakeRepo({
      tags: createMockTags(names),
      releases: names.map((name, index) => ({ id: 1000 + index, title: name, tagName: name, body: '' })),
    });
    vi.mocked(execFileSync).mockImplementation(createFakeGit(repo) as never);
    return repo;
  };

  /** Runs the action for a pull request with one commit that changes these files. */
  const runAction = async (prNumber: number, event: 'opened' | 'merged', files: string[]) => {
    const changedFiles = files.map((filename) => ({ filename }));
    stubOctokitReturnData('pulls.listFiles', { data: changedFiles });
    stubOctokitReturnData('pulls.listCommits', {
      data: [{ sha: `sha-${prNumber}`, commit: { message: 'feat: change' } }],
    });
    stubOctokitReturnData('repos.getCommit', { data: { files: changedFiles } });
    context.set({ prNumber, issueNumber: prNumber, isPrMergeEvent: event === 'merged' });

    await run();
  };

  /** Expects exactly these tags, and a release for each. */
  const expectReleased = (repo: FakeRepoState, names: string[]) => {
    expect(repo.tags.map((tag) => tag.name).toSorted()).toEqual(names);
    expect(repo.releases.map((release) => release.tagName).toSorted()).toEqual(names);
  };

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'modules-directory-'));
    workspaceDir = join(rootDir, 'repo');
    mkdirSync(join(workspaceDir, '.git'), { recursive: true });
    vi.stubEnv('TMPDIR', rootDir); // Where the action builds its release commits

    context.resetDefaults();
    context.set({ workspaceDir });
    config.resetDefaults();
    config.set({ modulesDirectory: 'modules', disableWiki: true });
  });

  afterEach(() => {
    rmSync(rootDir, { recursive: true, force: true });
  });

  it('should keep every release, continue the versions under the short names, and converge on a re-run', async () => {
    createModules('aws/vpc', 'modules/aws/vpc', 'modules/kms');
    const repo = createReleasedRepo('modules/aws/vpc/v1.0.0', 'modules/aws/vpc/v1.1.0', 'modules/kms/v2.0.0');

    // Setting the input is no release, and neither is a change in a directory that only has the name of a module
    const settingTheInput = ['.github/workflows/terraform-module-releaser.yml', 'aws/vpc/main.tf'];
    await runAction(1, 'opened', settingTheInput);
    expect(repo.comments.at(-1)?.body).toContain('No terraform modules updated in this pull request.');
    await runAction(1, 'merged', settingTheInput);
    expectReleased(repo, ['modules/aws/vpc/v1.0.0', 'modules/aws/vpc/v1.1.0', 'modules/kms/v2.0.0']);

    await runAction(2, 'opened', ['modules/aws/vpc/main.tf']);
    expect(repo.comments.at(-1)?.body).toMatch(/<code>aws\/vpc<\/code>.*\| minor \| v1\.1\.0 \| \*\*v1\.2\.0\*\*/);
    await runAction(2, 'merged', ['modules/aws/vpc/main.tf']);
    await runAction(2, 'merged', ['modules/aws/vpc/main.tf']);
    expectReleased(repo, ['aws/vpc/v1.2.0', 'modules/aws/vpc/v1.0.0', 'modules/aws/vpc/v1.1.0', 'modules/kms/v2.0.0']);
    expect(setFailed).not.toHaveBeenCalled();
  });

  it('should keep the names and versions of top-level modules that move into the directory', async () => {
    createModules('modules/aws/vpc', 'modules/kms');
    const repo = createReleasedRepo('aws/vpc/v1.1.0', 'kms/v2.0.0');

    // GitHub lists a moved file under its new path
    await runAction(1, 'merged', ['modules/aws/vpc/main.tf', 'modules/kms/main.tf']);

    expectReleased(repo, ['aws/vpc/v1.1.0', 'aws/vpc/v1.2.0', 'kms/v2.0.0', 'kms/v2.1.0']);
    expect(setFailed).not.toHaveBeenCalled();
  });

  it('should continue above the releases of a directory outside that has the path of the module', async () => {
    createModules('aws/vpc', 'modules/aws/vpc');
    const repo = createReleasedRepo('aws/vpc/v3.0.0', 'modules/aws/vpc/v1.1.0');

    await runAction(1, 'merged', ['modules/aws/vpc/main.tf']);

    // Nothing tells the old tag from one of the module, so it stays, and no version gets a second meaning
    expectReleased(repo, ['aws/vpc/v3.0.0', 'aws/vpc/v3.1.0', 'modules/aws/vpc/v1.1.0']);
    expect(setFailed).not.toHaveBeenCalled();
  });

  it('should release a module when an interrupted run released another one that is named like its full path', async () => {
    config.set({ modulesDirectory: 'aws' });
    createModules('aws/aws-vpc', 'aws/vpc');
    const repo = createReleasedRepo('aws-vpc/v1.1.0', 'aws/aws-vpc/v1.0.0', 'aws/vpc/v1.0.0');
    repo.releases[0].body = buildPrMarker(5);

    await runAction(5, 'merged', ['aws/aws-vpc/main.tf', 'aws/vpc/main.tf']);

    expectReleased(repo, ['aws-vpc/v1.1.0', 'aws/aws-vpc/v1.0.0', 'aws/vpc/v1.0.0', 'vpc/v1.1.0']);
    expect(setFailed).not.toHaveBeenCalled();
  });

  it('should delete the releases of a removed module under both names, and no others', async () => {
    createModules('modules/kms');
    const repo = createReleasedRepo('aws/vpc/v1.2.0', 'modules/aws/vpc/v1.1.0', 'modules/kms/v2.0.0');

    await runAction(1, 'merged', ['modules/aws/vpc/main.tf']);

    expectReleased(repo, ['modules/kms/v2.0.0']);
    expect(setFailed).not.toHaveBeenCalled();
  });

  it('should fail before it releases or deletes anything when the directory is mistyped', async () => {
    config.set({ modulesDirectory: 'modlues' });
    createModules('modules/kms');
    const repo = createReleasedRepo('modules/kms/v2.0.0');

    await runAction(1, 'merged', ['modules/kms/main.tf']);

    expect(setFailed).toHaveBeenCalledWith(expect.stringContaining("No Terraform modules found below 'modlues'."));
    expectReleased(repo, ['modules/kms/v2.0.0']);
  });
});
