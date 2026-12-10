import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type GitHubTokenLookup,
  MISSING_GITHUB_TOKEN_MESSAGE,
  readGitHubCliToken,
  readTokenFile,
  requireGitHubToken,
  resolveGitHubToken,
} from '@/tests/helpers/github-token';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The suites that use this helper mock these two modules for their other tests (releases.test.ts replaces both), and
// a mock applies to the helper's imports as well. The same mocks are active here, so the tests below that read a real
// file and run a real `gh` only pass while the helper bypasses them.
vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs')>()),
  readFileSync: vi.fn(() => {
    throw new Error('node:fs is mocked');
  }),
}));
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  execFileSync: vi.fn(() => {
    throw new Error('node:child_process is mocked');
  }),
}));

describe('helpers/github-token', () => {
  it('should run with node:fs and node:child_process mocked, as in the suites that call the real API', () => {
    expect(vi.isMockFunction(readFileSync)).toBe(true);
    expect(vi.isMockFunction(execFileSync)).toBe(true);
  });

  describe('resolveGitHubToken()', () => {
    const readTokenFileStub = vi.fn((path: string) => (path === '/token-file' ? 'from-file\n' : ''));
    const readGitHubCliTokenStub = vi.fn(() => 'from-gh\n');
    const resolveFrom = (env: NodeJS.ProcessEnv) =>
      resolveGitHubToken({ env, readTokenFile: readTokenFileStub, readGitHubCliToken: readGitHubCliTokenStub });

    beforeEach(() => {
      readTokenFileStub.mockClear();
      readGitHubCliTokenStub.mockClear();
    });

    it.each([
      {
        name: 'GITHUB_TOKEN ahead of every other source',
        env: { GITHUB_TOKEN: 'from-env', GH_TOKEN: 'from-gh-env', GITHUB_TOKEN_FILE: '/token-file' },
        expected: { token: 'from-env', source: 'GITHUB_TOKEN' },
      },
      {
        name: 'GH_TOKEN when GITHUB_TOKEN is not set',
        env: { GH_TOKEN: 'from-gh-env', GITHUB_TOKEN_FILE: '/token-file' },
        expected: { token: 'from-gh-env', source: 'GH_TOKEN' },
      },
      {
        name: 'the token file when neither variable is set',
        env: { GITHUB_TOKEN_FILE: '/token-file' },
        expected: { token: 'from-file', source: 'GITHUB_TOKEN_FILE' },
      },
      {
        name: 'the GitHub CLI when nothing else has a token',
        env: {},
        expected: { token: 'from-gh', source: 'gh auth token' },
      },
      {
        name: 'the next source when GITHUB_TOKEN is empty, as the devcontainer forwards it from a host without one',
        env: { GITHUB_TOKEN: '', GH_TOKEN: 'from-gh-env' },
        expected: { token: 'from-gh-env', source: 'GH_TOKEN' },
      },
      {
        name: 'the next source when a variable holds only whitespace',
        env: { GITHUB_TOKEN: ' \n', GITHUB_TOKEN_FILE: '/token-file' },
        expected: { token: 'from-file', source: 'GITHUB_TOKEN_FILE' },
      },
      {
        name: 'the GitHub CLI when the token file is missing or empty',
        env: { GITHUB_TOKEN_FILE: '/no-such-file' },
        expected: { token: 'from-gh', source: 'gh auth token' },
      },
    ])('should use $name', ({ env, expected }) => {
      expect(resolveFrom(env)).toEqual(expected);
    });

    it('should not start the GitHub CLI when an earlier source already has a token', () => {
      resolveFrom({ GITHUB_TOKEN_FILE: '/token-file' });

      expect(readGitHubCliTokenStub).not.toHaveBeenCalled();
    });

    it('should hand the environment to the GitHub CLI so it runs with the same PATH and host settings', () => {
      const env = { PATH: '/somewhere/bin' };

      resolveFrom(env);

      expect(readGitHubCliTokenStub).toHaveBeenCalledWith(env);
    });

    it('should return undefined when no source has a token', () => {
      const nothing: GitHubTokenLookup = { env: {}, readTokenFile: () => '', readGitHubCliToken: () => '' };

      expect(resolveGitHubToken(nothing)).toBeUndefined();
    });
  });

  describe('requireGitHubToken()', () => {
    const nothing: GitHubTokenLookup = { env: {}, readTokenFile: () => '', readGitHubCliToken: () => '' };

    it('should return the token that was found', () => {
      expect(requireGitHubToken({ ...nothing, env: { GITHUB_TOKEN: 'from-env' } })).toBe('from-env');
    });

    it('should fail with setup instructions when no token is found, rather than let the tests be skipped', () => {
      expect(() => requireGitHubToken(nothing)).toThrow(MISSING_GITHUB_TOKEN_MESSAGE);
    });

    it.each(['gh auth login', 'GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN_FILE', 'devcontainer'])(
      'should mention %s in the setup instructions',
      (hint) => {
        expect(MISSING_GITHUB_TOKEN_MESSAGE).toContain(hint);
      },
    );
  });

  describe('readTokenFile()', () => {
    let directory: string;

    beforeAll(() => {
      directory = mkdtempSync(join(tmpdir(), 'github-token-file-'));
    });

    afterAll(() => {
      rmSync(directory, { recursive: true, force: true });
    });

    it('should return the contents of the file', () => {
      const path = join(directory, 'token');
      writeFileSync(path, 'from-real-file\n');

      expect(readTokenFile(path)).toBe('from-real-file\n');
    });

    it('should return an empty string when the file does not exist', () => {
      expect(readTokenFile(join(directory, 'missing'))).toBe('');
    });
  });

  describe('readGitHubCliToken()', () => {
    // A stand-in `gh` on PATH keeps these tests independent of whether this machine has the GitHub CLI or a login.
    let directory: string;

    /** Creates a directory holding an executable `gh` shell script, to be used as the only PATH entry. */
    const installFakeGitHubCli = (script: string): string => {
      const bin = mkdtempSync(join(directory, 'bin-'));
      const gh = join(bin, 'gh');
      writeFileSync(gh, `#!/bin/sh\n${script}\n`);
      chmodSync(gh, 0o755);
      return bin;
    };

    beforeAll(() => {
      directory = mkdtempSync(join(tmpdir(), 'github-token-cli-'));
    });

    afterAll(() => {
      rmSync(directory, { recursive: true, force: true });
    });

    it('should return an empty string when the GitHub CLI is not installed', () => {
      expect(readGitHubCliToken({ PATH: directory })).toBe('');
    });

    it.skipIf(process.platform === 'win32')('should return what `gh auth token` prints for github.com', () => {
      const bin = installFakeGitHubCli('[ "$*" = "auth token --hostname github.com" ] && echo from-gh-cli');

      expect(readGitHubCliToken({ PATH: bin })).toBe('from-gh-cli\n');
    });

    it.skipIf(process.platform === 'win32')('should return an empty string when the GitHub CLI is logged out', () => {
      const bin = installFakeGitHubCli('echo "You are not logged into any GitHub hosts." >&2; exit 1');

      expect(readGitHubCliToken({ PATH: bin })).toBe('');
    });
  });
});
