/**
 * Node's own `node:fs` and `node:child_process`, whatever the calling test file has mocked.
 *
 * `vi.mock()` replaces a module for every import in a test file's module graph, this helper's included, and the suites
 * that call the real API also mock these two for their other tests (releases.test.ts replaces both). Read through such
 * a mock, the token file comes back empty and `gh` prints nothing, so a token that exists is reported as missing.
 * `process.getBuiltinModule()` does not go through the module graph, so it always returns the real module.
 */
const { readFileSync } = process.getBuiltinModule('node:fs');
const { execFileSync } = process.getBuiltinModule('node:child_process');

/**
 * Finds a GitHub token for the tests that call the real GitHub API.
 *
 * Those tests only read public data, so any valid token works. Rather than insisting on one environment variable, the
 * lookup tries every place a developer is likely to be logged in already. The first source that has a token wins:
 *
 * 1. `GITHUB_TOKEN` — what CI sets, and what the devcontainer forwards from the host environment
 * 2. `GH_TOKEN` — the GitHub CLI's own variable
 * 3. `GITHUB_TOKEN_FILE` — a file that holds the token; the devcontainer points it at the login handed over from the
 *    host (see `initializeCommand` in .devcontainer/devcontainer.json)
 * 4. `gh auth token` — the GitHub CLI login on this machine
 *
 * The token is never logged, and no error message contains it.
 */

/** Where a token was found. */
export type GitHubTokenSource = 'GITHUB_TOKEN' | 'GH_TOKEN' | 'GITHUB_TOKEN_FILE' | 'gh auth token';

export interface ResolvedGitHubToken {
  token: string;
  source: GitHubTokenSource;
}

/** The places a token is read from. Tests replace them; everything else uses the defaults. */
export interface GitHubTokenLookup {
  /** Environment that holds `GITHUB_TOKEN`, `GH_TOKEN`, and `GITHUB_TOKEN_FILE`. */
  env: NodeJS.ProcessEnv;
  /** Returns the contents of a token file, or an empty string when it cannot be read. */
  readTokenFile: (path: string) => string;
  /** Returns the GitHub CLI's token, or an empty string when the CLI is missing or logged out. */
  readGitHubCliToken: (env: NodeJS.ProcessEnv) => string;
}

/** Thrown by {@link requireGitHubToken}. Says what to do, because the reader is usually a contributor's first run. */
export const MISSING_GITHUB_TOKEN_MESSAGE = [
  'No GitHub token found. The tests that call the real GitHub API need one; they only read public data, so any',
  'valid token works. Any one of these is enough:',
  '  - log in with the GitHub CLI: gh auth login',
  '  - set GITHUB_TOKEN or GH_TOKEN in your environment',
  '  - set GITHUB_TOKEN_FILE to the path of a file that contains the token',
  'In the devcontainer the token comes from the host: log in with the GitHub CLI there, then reopen the container.',
  'See docs/testing.md ("GitHub token").',
].join('\n');

/**
 * Reads a token file.
 *
 * @param path - Path of a file that contains nothing but the token
 * @returns The file's contents, or an empty string when the file is missing or unreadable
 */
export function readTokenFile(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

/**
 * Asks the GitHub CLI for the token of its github.com login.
 *
 * @param env - Environment for the `gh` process; its `PATH` decides which `gh` runs
 * @returns What `gh auth token` prints, or an empty string when the CLI is missing, logged out, or too slow
 */
export function readGitHubCliToken(env: NodeJS.ProcessEnv): string {
  try {
    // stderr is discarded: "not logged in" is an expected outcome here, not something to print.
    return execFileSync('gh', ['auth', 'token', '--hostname', 'github.com'], {
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 10_000,
    });
  } catch {
    return '';
  }
}

/**
 * Looks for a GitHub token in every supported place.
 *
 * @param lookup - Replacements for the default sources (used by tests)
 * @returns The token and where it came from, or `undefined` when no source has one
 */
export function resolveGitHubToken(lookup?: Partial<GitHubTokenLookup>): ResolvedGitHubToken | undefined {
  const from: GitHubTokenLookup = { env: process.env, readTokenFile, readGitHubCliToken, ...lookup };

  // Ordered cheapest first, so the GitHub CLI only starts when nothing else has a token.
  const sources: [GitHubTokenSource, () => string | undefined][] = [
    ['GITHUB_TOKEN', () => from.env.GITHUB_TOKEN],
    ['GH_TOKEN', () => from.env.GH_TOKEN],
    ['GITHUB_TOKEN_FILE', () => (from.env.GITHUB_TOKEN_FILE ? from.readTokenFile(from.env.GITHUB_TOKEN_FILE) : '')],
    ['gh auth token', () => from.readGitHubCliToken(from.env)],
  ];

  for (const [source, read] of sources) {
    // An empty value counts as absent: the devcontainer forwards GITHUB_TOKEN as "" from a host that has none.
    const token = read()?.trim();
    if (token) {
      return { token, source };
    }
  }

  return undefined;
}

/**
 * Returns a GitHub token or fails with setup instructions.
 *
 * Real-API tests fail rather than skip when no token is available: a skipped test reports green without having run.
 *
 * @param lookup - Replacements for the default sources (used by tests)
 * @returns The token
 * @throws {Error} When no source has a token
 */
export function requireGitHubToken(lookup?: Partial<GitHubTokenLookup>): string {
  const resolved = resolveGitHubToken(lookup);
  if (!resolved) {
    throw new Error(MISSING_GITHUB_TOKEN_MESSAGE);
  }

  return resolved.token;
}
