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
npm run test:e2e        # End-to-end tests against GitHub (see "End-to-end tests")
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

## End-to-end tests

`npm run test:e2e` runs the action for real. Each scenario in `__tests__/e2e/*.e2e.ts` creates a throwaway public
repository in the [terraform-module-releaser-sandbox](https://github.com/terraform-module-releaser-sandbox)
organization, commits a workflow that runs the action under test, opens and merges pull requests there, and checks the
comments, tags, releases, and outputs of the action. `npm run test` does not run them: its pattern, `*.test.ts`, does
not match.

A passing run prints only the test names and totals, like `npm run test`. A failing scenario writes a report before its
repository is deleted, so the failure can be understood without it: the error, with what the check expected and what it
got, each workflow run with its result and duration, the tags, releases, and pull request comments in the repository,
and the end of the last run's job log. In CI the report is in the job summary of the **E2E** run. Locally it goes to the
console. A scenario that fails before it has a repository, for example because every wiki repository stays in use, shows
only its error.

### What belongs in an end-to-end test

Unit tests come first. They cover every input, every branch, and every message, and a new feature is tested there. An
end-to-end test exists for what they cannot prove, because they replace Git, GitHub, the wiki, and terraform-docs with
fakes: that a core flow works against the real ones.

| Scenario                | What only a real run shows                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| `first-release.e2e.ts`  | Tags that hold one module, releases, comments, and outputs as GitHub stores them                 |
| `release-plan.e2e.ts`   | One plan comment across pushes; nothing released without a merge; the error of a read-only token |
| `self-healing.e2e.ts`   | A re-run restores a deleted release, and a re-run of an old pull request deletes nothing         |
| `module-removal.e2e.ts` | Tags and releases of a removed module are announced, then deleted                                |
| `inputs.e2e.ts`         | Inputs reach the tags, releases, and outputs; `modules-directory`, set later, keeps old tags     |
| `wiki.e2e.ts`           | terraform-docs runs, and the wiki gets its pages; the error when the wiki is not initialized     |
| `windows.e2e.ts`        | A Windows runner can release a module and publish its wiki page                                  |

So a change needs an end-to-end test only when it adds or changes a core flow, or depends on how GitHub, Git, or
terraform-docs behaves. A new input, keyword, format, or message does not: its unit test is enough. Do not repeat a unit
test here; the same rule in two places has to be changed in two places.

### Structuring scenarios

The steps of a scenario run in order in one repository. Scenarios run in parallel, up to 20 at a time, each in a
repository of its own. Every scenario uses the action from one more repository, to which the run publishes it once, the
way users get it. A new repository costs setup time and GitHub requests; every pull request in a scenario makes that
scenario longer, and the suite takes at least as long as its longest scenario. So:

- Stack checks that can follow each other in one scenario: a first release, then a change to one module, then the next
- Start a new scenario when a check needs another starting state or other action inputs, or when the scenario it would
  join is already among the longest
- A scenario never relies on another one: they run at the same time, in any order
- Scenarios run on Linux. `windows.e2e.ts` is the exception, and its one scenario is meant to stay the only one: it
  shows that the action works on a Windows runner at all, where it uses other builds of Git and terraform-docs,
  PowerShell, and paths with backslashes. Windows runners are slower, so test everything else on Linux, and what depends
  on Windows paths in the unit tests, which run on both
- Group related scenarios in one file, named after the behavior they cover; they still run in parallel
- Set `wiki: true` only to check what ends up in the wiki. GitHub has no API to initialize a wiki, so these scenarios
  lease one of five permanent repositories (`wiki-1` to `wiki-5`), which all runs share

### Credentials

The harness acts as a GitHub App that is installed on the sandbox organization only, so it needs the App's credentials:

| Variable                   | Value                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------- |
| `E2E_APP_CLIENT_ID`        | The App's client ID, from the App's settings page                                      |
| `E2E_APP_PRIVATE_KEY_FILE` | Path of the App's private key (`.pem`); or set `E2E_APP_PRIVATE_KEY` to the key itself |
| `E2E_BUNDLE_DIR`           | Optional: a built action (`action.yml` and `dist/`) to test instead of this checkout   |
| `E2E_KEEP_REPOS`           | Optional: `true` keeps every repository instead of deleting it                         |
| `E2E_ORG`                  | Optional: another sandbox organization                                                 |

To set them up once for the devcontainer, on the host (with the repository inside WSL, that is WSL):

1. Save the key as `~/.config/terraform-module-releaser/e2e-app-key.pem`, readable only by you (`chmod 600`)
2. Add `export E2E_APP_CLIENT_ID=<client ID>` to your login profile (for bash: `~/.bash_profile`, or `~/.profile` when
   that file does not exist), not to `~/.bashrc`, which login shells do not read by themselves
3. Restart the editor, so that it sees the new variable, and rebuild the container

They travel like the [GitHub token](#in-the-devcontainer): each time the container starts, `initializeCommand` copies
the key to `.devcontainer/.e2e-app-key.pem`, which is git-ignored and readable only by its owner, and `remoteEnv`
forwards the client ID. Without them everything but `npm run test:e2e` works, and that one fails with these
instructions.

### How a run works

Before the first scenario starts, the global setup (`__tests__/e2e/harness/global-setup.ts`):

- exchanges the credentials for an installation token, then removes the key and its path from the environment that the
  test workers start with, since they need only the token
- builds the action from this checkout with the command that `npm run package` runs, into a temporary directory, so
  `dist/` stays as release automation left it, and publishes it to a repository in the sandbox organization
- deletes `e2e-` repositories in the sandbox organization that are more than three days old, which canceled runs or
  `E2E_KEEP_REPOS` left behind

On a pull request, `.github/workflows/e2e.yml` runs the suite as the **E2E** check: the action, the scenarios, and the
harness all come from that pull request, so a new test proves itself there. The credentials are secrets of the `e2e`
environment, which only `main` and pull request runs may use. Runs that Dependabot starts read Dependabot secrets with
the same names instead. It also runs on `main` after a merge.

Every scenario deletes its repository when it ends, pass or fail, after a failed one has written its report. With
`E2E_KEEP_REPOS` set to `true`, the run keeps them all and prints the link of each. Repository names start with `e2e-`,
and nothing permanent in the sandbox organization may use that prefix.

The wiki repositories are the exception. A scenario claims a free one by creating the ref `refs/e2e/lease` in it, which
GitHub refuses when another run has created it first. A claim that a canceled run never gave back runs out after 30
minutes. Each scenario starts looking at a random repository, so that all of them get used. Once it has one, it starts
the repository over: it deletes the tags, releases, and branches, makes main a single new commit, and leaves the wiki
only a home page. When the scenario ends, it gives the repository back.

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
6. **Linux and Windows** — CI runs the suite on both. Build file system paths with `node:path`, and write an expected
   one as `normalize('modules/vpc')`. Module names, tags, and paths from GitHub have `/` on both systems
7. **Real-API tests** — Switch to the real client in `beforeAll` and back in `afterAll`. Do not check for a token and do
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
