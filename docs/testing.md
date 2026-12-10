# Testing Guide

This document covers the test infrastructure, mock architecture, and patterns for writing tests in the Terraform Module
Releaser project.

## Overview

- **Framework**: Vitest with V8 coverage
- **Test location**: `__tests__/` mirrors `src/` structure
- **Mock location**: `__mocks__/` for module-level mocks
- **Coverage scope**: `src/` only (excludes tests, mocks, `src/types/`)

## Running Tests

```bash
npm run test            # Full suite with coverage report
npm run test:watch      # Watch mode for development (re-runs on file changes)
```

Four suites call the real GitHub API and need a token. `npm run test` finds one by itself wherever you are already
logged in — see [GitHub token](#github-token). Without a token those suites fail; they are never skipped.

## GitHub token

`tags.test.ts`, `releases.test.ts`, `pull-request.test.ts`, and `utils/github.test.ts` each contain tests that call the
real GitHub API. They only read public data of this repository, so any valid token works and it needs no scopes.

A missing token is a failure, not a skip: a skipped test reports green without having run. To keep that from getting in
anyone's way, `requireGitHubToken()` in `__tests__/helpers/github-token.ts` looks in every place a developer is likely
to be logged in already, and uses the first token it finds:

| Order | Source              | Where it comes from                                                           |
| ----- | ------------------- | ----------------------------------------------------------------------------- |
| 1     | `GITHUB_TOKEN`      | CI (`test.yml` passes the workflow token), or a token exported in your shell  |
| 2     | `GH_TOKEN`          | The GitHub CLI's own variable                                                 |
| 3     | `GITHUB_TOKEN_FILE` | The path of a file that contains the token — how the devcontainer receives it |
| 4     | `gh auth token`     | The GitHub CLI login on this machine (`gh auth login`), for github.com        |

An empty value counts as absent. When no source has a token, the suites fail in `beforeAll` with a message that lists
these options. The token is never printed, and no error message contains it.

### In the devcontainer

The container has no GitHub CLI and no login of its own, so it borrows the host's. Two lines in
`.devcontainer/devcontainer.json` do it:

- `initializeCommand` runs **on the host** each time the container starts or an editor connects to it. It writes the
  output of `gh auth token` to `.devcontainer/.github-token`, a file that is git-ignored and readable only by its owner.
  With no `gh` or no login the file ends up empty, which counts as no token, and the command can never stop the
  container from starting
- `containerEnv` sets `GITHUB_TOKEN_FILE` to that file's path inside the container, which is source 3 above

So: run `gh auth login` once on the host, then reopen the container. "Host" means wherever the repository folder lives —
with the repository inside WSL, that is WSL, not Windows. On Windows without WSL the command does nothing; set
`GITHUB_TOKEN` there instead.

A `GITHUB_TOKEN` set on the host is forwarded as well (`remoteEnv`) and takes precedence, but only when the editor can
see it. VS Code reads the environment of a fresh login shell, so the variable has to come from a login profile (for
bash: `~/.bash_profile`, or `~/.profile` when that file does not exist). An `export` typed into one terminal does not
reach the container.

The file holds your GitHub CLI login with all of its scopes, and anything that runs in the container can read it. To
give the container less, set `GITHUB_TOKEN` to a token that has no scopes: it is used first.

`__tests__/devcontainer.test.ts` guards this wiring and runs the command against a stand-in `gh`.

## Test Setup (`__tests__/_setup.ts`)

The global setup file runs before every test file:

1. **Auto-mocks**: `vi.mock('@actions/core')`, `vi.mock('@/config')`, `vi.mock('@/context')`
2. **Environment variables**: Sets required GitHub env vars (`GITHUB_EVENT_NAME`, `GITHUB_REPOSITORY`, etc.)
3. **Input setup**: Calls `setupTestInputs()` in `beforeEach` to set `INPUT_*` env vars from action.yml defaults
4. **Console silencing**: Stubs `console.time`/`console.timeEnd` to reduce noise

## Mock Architecture

The project uses a sophisticated 3-tier mock system:

### Tier 1: `__mocks__/@actions/core.ts`

Replaces the `@actions/core` package globally. All functions are `vi.fn()` spies.

- **Silenced**: `info`, `debug`, `warning`, `error`, `notice`, `startGroup`, `endGroup`, `group`
- **Real implementations**: `getInput` and `getBooleanInput` delegate to actual implementations (read `INPUT_*` env
  vars), enabling tests to control action inputs via environment variables
- **`setFailed`**: Throws an error in tests for easier assertion

### Tier 2: `__mocks__/config.ts`

Proxy-based mock config singleton with two helper methods:

- **`.set({...})`** — Override specific config values for a test
- **`.resetDefaults()`** — Restore all values to action.yml defaults

The mock loads real defaults by calling `createConfigFromInputs()` from `src/utils/metadata.ts`, which reads `INPUT_*`
env vars set by `setupTestInputs()`.

Tests import it from `@/mocks/config` (and the context mock from `@/mocks/context`). `@/config` resolves to the same
object while tests run, but only the mock's type has `set()` and `resetDefaults()`.

```typescript
// In a test:
import { config } from '@/mocks/config';
config.set({ deleteLegacyTags: false, disableWiki: true });
// ... run test ...
config.resetDefaults(); // restore in beforeEach/afterEach
```

### Tier 3: `__mocks__/context.ts`

Proxy-based mock context with helper methods:

- **`.set({...})`** — Override specific context values
- **`.resetDefaults()`** — Restore defaults
- **`.useRealOctokit()`** — Switch to real authenticated Octokit client; it finds a token itself and throws setup
  instructions without one (see [GitHub token](#github-token))
- **`.useMockOctokit()`** — Switch back to mock Octokit (default)

Default context provides: mock repository info (`techpivot/terraform-module-releaser`), PR number 1, workspace
directory, and a mock Octokit instance.

## Test Helpers (`__tests__/helpers/`)

### `action-defaults.ts`

Reads `action.yml` at test time to extract input defaults. Ensures tests always match production defaults even when
action.yml changes.

When action inputs are added, removed, or renamed in `action.yml`, update both `src/utils/metadata.ts` (`ACTION_INPUTS`)
and `__tests__/utils/metadata.test.ts` in the same change.

### `inputs.ts`

- **`setupTestInputs(overrides?)`** — Sets `INPUT_*` env vars from action.yml defaults, with optional overrides
- Exports categorized arrays: `requiredInputs`, `optionalInputs`, `booleanInputs`, `arrayInputs`, `stringInputs`,
  `numberInputs`
- Used in `_setup.ts` beforeEach to ensure clean input state

### `octokit.ts`

Sophisticated Octokit mock system:

- **`MockStore`** — Internal store for mock return values and implementations
- **`stubOctokitReturnData(endpoint, response)`** — Set the mock response of one endpoint, named `'namespace.method'`
  (for example `'repos.listTags'`). `response` is the response object and is merged over the endpoint's default, so
  `{ data: ... }` is usually all it needs
- **`stubOctokitImplementation(endpoint, fn)`** — Replace an endpoint with a function that receives the request
  parameters and returns the response object, for responses that depend on the request
- **`createRealOctokit()`** — Creates real authenticated Octokit for the real-API tests, with the token from
  `requireGitHubToken()`

```typescript
// Mock a specific API call:
stubOctokitReturnData('repos.listTags', {
  data: [{ name: 'module/v1.0.0', commit: { sha: 'abc123' } }],
});

// Mock with custom logic:
stubOctokitImplementation('repos.getCommit', async ({ ref }) => ({
  data: { files: [{ filename: ref === 'sha1' ? 'main.tf' : 'variables.tf' }] },
}));
```

### `github-token.ts`

Finds a token for the real-API tests (lookup order: [GitHub token](#github-token)):

- **`requireGitHubToken()`** — Returns a token, or throws an error that says how to get one
- **`resolveGitHubToken()`** — The lookup itself; returns the token and the source it came from, or `undefined`

### `terraform-module.ts`

Factory functions for test fixtures:

- **`createMockTerraformModule(options)`** — Creates a `TerraformModule` for `options.directory` (required), optionally
  with `commits` or `commitMessages`, `tags` (names that start with the module name, such as `modules/vpc/v1.0.0`), and
  `releases`
- **`createMockTag(name, commitSHA?)`** — Creates a `GitHubTag`; the SHA defaults to a value derived from the name
- **`createMockTags(names)`** — Creates one `GitHubTag` per tag name

## Writing New Tests

### Structure

```typescript
import { config } from '@/mocks/config';
import { context } from '@/mocks/context';
import { stubOctokitReturnData } from '@/tests/helpers/octokit';
import { beforeEach, describe, expect, it } from 'vitest';

describe('featureName', () => {
  beforeEach(() => {
    config.resetDefaults();
    context.resetDefaults();
  });

  it('should describe expected behavior clearly', async () => {
    // Arrange
    config.set({ disableWiki: true });
    stubOctokitReturnData('repos.listTags', {
      data: [{ name: 'module/v1.0.0', commit: { sha: 'abc123' } }],
    });

    // Act
    const result = await functionUnderTest();

    // Assert
    expect(result).toBe(expectedValue);
  });
});
```

### Best Practices

1. **Descriptive test names** — Use `it('should ...')` format that explains expected behavior
2. **Reset state** — Always reset config/context in `beforeEach`
3. **Minimal mocking** — Only mock what's necessary; let real code run where possible
4. **Isolated tests** — Each test should be independent; no shared mutable state between tests
5. **Use factories** — Prefer `createMockTerraformModule()` over manual object construction
6. **Real-API tests** — Switch to the real client in `beforeAll` and back in `afterAll`. Do not check for a token and do
   not skip: `useRealOctokit()` finds one or throws (see [GitHub token](#github-token)):

```typescript
describe('getAllTags() - real API queries', () => {
  beforeAll(async () => {
    await context.useRealOctokit();
  });

  afterAll(() => {
    context.useMockOctokit();
  });
  // ...
});
```

### Wiki Test Fixtures

Wiki fixture files in `__tests__/fixtures/` use Unicode characters in filenames to match the wiki slug behavior:

- `∕` (U+2215) replaces `/` in paths
- `‒` (U+2012) replaces `-` in module names

Handle these carefully when creating or modifying fixtures.

## Path Aliases

Configured in both `tsconfig.json` and `vitest.config.ts`:

| Alias      | Maps to      |
| ---------- | ------------ |
| `@/`       | `src/`       |
| `@/tests/` | `__tests__/` |
| `@/mocks/` | `__mocks__/` |

## Coverage

V8 coverage is collected on `src/` with these exclusions:

- `__tests__/` — Test files
- `__mocks__/` — Mock files
- `src/types/` — Type-only files (no runtime code)

Coverage reporters: `json-summary`, `text` (console), `lcov` (HTML + SonarQube), `cobertura` (GitHub Code Quality).
