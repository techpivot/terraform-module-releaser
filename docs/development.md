# Development Guide

This document covers the development environment, workflow, CI/CD pipeline, and release process for the Terraform Module
Releaser project.

## Development Environment

### DevContainer (Recommended)

The repository includes a pre-configured devcontainer with:

- **Image**: `mcr.microsoft.com/devcontainers/javascript-node:24-trixie` — Node baked into the image (no node feature;
  see [node.md](node.md) for why re-adding it is a silent failure mode)
- **Named volumes**: `node_modules` and the npm cache (`~/.npm`) persist across container rebuilds, so
  `npm ci --prefer-offline` rebuilds fast without re-downloading packages
- **Post-create script**: Sets Git safe directory, fixes volume ownership, runs `npm ci`
- **Visual Studio Code extensions**: Biome, GitHub Actions, Markdown tools, GitHub PR extension
- **Formatting config**: Biome as default formatter for TS/JS/JSON, Markdown, and YAML
- **GitHub token**: The host's GitHub CLI login is handed to the container each time it starts, and a `GITHUB_TOKEN`
  from the host's login environment is forwarded too — the tests that call the real API need one
  ([testing.md](testing.md#github-token))

### Manual Setup

1. Install the Node.js version pinned in `.node-version`; anything satisfying `engines.node` also works (see
   [node.md](node.md) for the version policy)
2. Run `npm ci --no-fund`
3. Log in with the GitHub CLI (`gh auth login`) or export `GITHUB_TOKEN` — the tests that call the real API need a token
   and find either one ([testing.md](testing.md#github-token))

## Development Workflow

### Making Changes

1. Create a feature branch from `main`
2. Make changes in `src/`
3. Add or update tests in `__tests__/`
4. Run validation:

   ```bash
   npm run fix             # Format everything, then autofix lint findings
   npm run lint            # All linters (code, types, workflows)
   npm run test            # Full test suite with coverage
   ```

5. Commit using Conventional Commits format

### Conventional Commits

All commits must follow the [Conventional Commits](https://www.conventionalcommits.org/) specification:

| Prefix      | Purpose            | Example                                |
| ----------- | ------------------ | -------------------------------------- |
| `feat:`     | New feature        | `feat: add SSH source format option`   |
| `fix:`      | Bugfix             | `fix: handle empty module directory`   |
| `chore:`    | Maintenance        | `chore: update dependencies`           |
| `docs:`     | Documentation      | `docs: improve wiki generation guide`  |
| `refactor:` | Code restructuring | `refactor: simplify tag normalization` |
| `test:`     | Test changes       | `test: add coverage for edge cases`    |

## Tooling

### Biome (Linting & Formatting)

- Handles all formatting and linting for TS/JS/JSON, Markdown, and YAML
- Config: `biome.json`
- NOT ESLint or Prettier
- 120-char line width, 2-space indent, LF endings, single quotes, trailing commas, semicolons
- Markdown prose is wrapped at 120 characters (`proseWrap: always`), and code samples inside Markdown are formatted too

### TypeScript

- Strict mode with all strict checks enabled
- Target: ECMAScript 2024, Module: ECMAScript 2022, ModuleResolution: bundler — the target is bounded by the GitHub
  Actions runtime, not local Node (see [node.md](node.md))
- Path aliases configured in `tsconfig.json` and `vitest.config.ts`
- Type-check only: `npm run lint:types` (uses `--noEmit`)

> [!IMPORTANT]
>
> **TypeScript is frozen on 6.x.** TypeScript 7 ships no stable programmatic API — its main entry resolves to
> `lib/version.cjs`, which exports only `{version, versionMajorMinor}`, and the compiler API moved behind
> `./unstable/*`. [`@vercel/ncc`](https://github.com/vercel/ncc) bundles `ts-loader`, which calls `ts.sys.fileExists`,
> so `npm run package` fails with `Cannot read properties of undefined (reading 'fileExists')`. Tracked upstream as
> [vercel/ncc#1336](https://github.com/vercel/ncc/issues/1336) (open, `help wanted`).
>
> The trap is that nothing else catches it: `tsc --noEmit` invokes the **CLI**, which works fine under 7.x, and Vitest
> strips the types without loading the compiler at all — only the bundler consumes the API.
> **Always run `npm run package` when changing the TypeScript major.** Dependabot is configured to ignore `typescript`
> majors (`.github/dependabot.yml`); unfreeze only once the upstream issue closes and `npm run package` succeeds.
>
> Last re-tested in December 2026 with `@vercel/ncc` 0.45.0: `typescript` 7.0.2 and 7.1.0-beta both pass
> `npm run lint:types` and both fail `npm run package` with the error above. To re-test a candidate, run
> `npm install --no-save typescript@<version> && npm run package`, then `git checkout -- dist && npm ci` to restore.
> `--no-save` changes `node_modules` only — `package.json` and `package-lock.json` stay as they are (checked with npm
> 11.19) — so `npm ci` puts the pinned version back.

### Dependencies Held Back on Purpose

`npm outdated` is expected to list these. Anything else it lists is free to update.

| Package          | Held at                              | Why                                                                               | Moves when                                                   |
| ---------------- | ------------------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `typescript`     | 6.x                                  | `npm run package` fails on 7.x (see above)                                        | vercel/ncc#1336 closes and the bundle builds                 |
| `@types/node`    | The Actions runtime major (24)       | It is the compile-time guard for what the runner can execute ([node.md](node.md)) | GitHub ships a new action runtime — a breaking major release |
| `@octokit/types` | The major `@octokit/core` depends on | Only the test helper imports it, so a newer major gains nothing on its own        | `npm view @octokit/core dependencies` shows the newer major  |

Dependabot ignores the `typescript` and `@types/node` majors (`.github/dependabot.yml`). It still proposes
`@octokit/types` by itself; leave that pull request open until Octokit's own packages have moved. Ahead of them, npm
nests a private copy of the older major under each one — six extra copies and 35 MB when 19.0.0 came out.

## CI/CD Pipeline

### Pull Request Workflows

When a PR is opened or updated against `main`, these workflows run, all at the same time. Test, E2E, Lint, and CodeQL
run again on `main` after the merge:

| Workflow   | File         | Purpose                                                                                                          |
| ---------- | ------------ | ---------------------------------------------------------------------------------------------------------------- |
| **Build**  | `build.yml`  | Bundles the action (`npm run package`); on release pull requests, also checks that the committed `dist/` matches |
| **Test**   | `test.yml`   | Unit: Vitest suite (`npm run test`) and SonarQube analysis; Coverage: uploads coverage to GitHub Code Quality    |
| **E2E**    | `e2e.yml`    | Runs the built action in throwaway sandbox repositories (`npm run test:e2e`); see below for contributors         |
| **Lint**   | `lint.yml`   | `npm run format:check` + `npm run lint`, then a CI-only gitleaks secret scan                                     |
| **CodeQL** | `codeql.yml` | Security and quality analysis (CodeQL) of `src/` and the workflow files                                          |

#### Pull requests from outside contributors

Every check runs in the pull request, on its own code and its own tests. GitHub gives no secrets to the normal workflows
of somebody without write access, so the two checks that need them have a workflow of their own. GitHub always takes
that file from `main`:

| Workflow                 | File                     | How it runs                                                                                  |
| ------------------------ | ------------------------ | -------------------------------------------------------------------------------------------- |
| **E2E (contributors)**   | `e2e-contributors.yml`   | Waits until a maintainer approves the run (Review deployments), again after every push       |
| **Sonar (contributors)** | `sonar-contributors.yml` | Starts by itself when Test has passed. Reads the files and the coverage report, runs no code |

Read the changes before approving an E2E run: it executes the contributor's code with the credentials of the sandbox
App, and shares the build cache of `main`. The approval is a rule of the `e2e-contributors` environment (Settings →
Environments), which must keep its required reviewer. The credentials themselves are only in the `e2e` environment.

The upload to GitHub Code Quality stays off for these pull requests, because its action does not support them. SonarQube
shows their coverage.

Three services report on code health, each in its own place:

- **CodeQL** (`codeql.yml`) runs the `security-and-quality` query suite on `src/` and on the workflow files. Results
  appear under Security → Code scanning.
- **SonarQube Cloud** (`test.yml`) is the quality gate on every pull request: new issues, duplication, and coverage on
  new code. Deliberate exceptions are listed, with the reason, in `sonar-project.properties`.
- **GitHub Code Quality** is kept for its coverage view, which the "Coverage" job in `test.yml` feeds. Its own managed
  CodeQL scan duplicates `codeql.yml`, so it is meant to stay switched off (Settings → Code quality → Configure CodeQL
  workflow, with no language selected).

### Release Workflows

| Workflow          | File                | Trigger           | Purpose                                                                                   |
| ----------------- | ------------------- | ----------------- | ----------------------------------------------------------------------------------------- |
| **Release Start** | `release-start.yml` | Manual dispatch   | Validates version, bumps package.json, builds, generates AI changelog, creates release PR |
| **Release**       | `release.yml`       | Release PR merged | Creates Git tag + GitHub release with notes                                               |

### Release Process

1. Maintainer manually triggers **Release Start** workflow with a version number
2. Workflow: validates version → bumps package.json → runs build + tests → generates changelog (via OpenAI in
   `scripts/changelog.js`) → creates PR titled `chore(release): vX.Y.Z`
3. The release PR triggers all standard CI workflows, where **Build / Verify dist** checks the committed `dist/`
4. After review and merge, **Release** workflow creates the Git tag and GitHub release

> **Important**: Contributors should never manually create releases, modify `dist/`, or check in bundle artifacts.

## Build

### Package for Distribution

```bash
npm run package     # Build dist/ via @vercel/ncc
```

This bundles `src/index.ts` and all dependencies into `dist/index.js` (single file) with source maps. The `dist/`
directory is only committed during the automated release process.

### Action Runtime

- `action.yml` specifies `node24` as the runtime
- The action runs on GitHub Actions runners (Ubuntu), on the Node.js 24 build the runner bundles — not on whatever Node
  the job installs
- Entry point: `dist/index.js`

## Key Scripts

Names follow the [ESLint package.json conventions](https://eslint.org/docs/latest/contribute/package-json-conventions):
`lint*` analyzes, `format*` rewrites, `:fix` applies corrections, `:check` never mutates.

| Script          | Command                                 | Purpose                            |
| --------------- | --------------------------------------- | ---------------------------------- |
| `format`        | `biome format --write .`                | Rewrite files to match style       |
| `format:check`  | `biome format .`                        | Verify formatting, change nothing  |
| `fix`           | `format` + `lint:code:fix`              | Every available autofix            |
| `lint`          | all `lint:*` below                      | Every linter                       |
| `lint:code`     | `biome lint .`                          | Static analysis (code, docs, YAML) |
| `lint:code:fix` | `biome lint --write .`                  | Autofix code lint findings         |
| `lint:types`    | `tsc --noEmit`                          | TypeScript type checking           |
| `lint:actions`  | `external-linter.mjs actionlint`        | Workflow correctness               |
| `test`          | `vitest run --coverage`                 | Full test suite with coverage      |
| `test:watch`    | `vitest`                                | Watch mode for development         |
| `package`       | `ncc build src/index.ts -o dist`        | Build distribution bundle          |
| `coverage`      | `make-coverage-badge --output-path ...` | Generate coverage badge SVG        |

`lint:actions` shells out to actionlint, a Go binary with no first-party npm package. A missing binary is skipped
locally with an install hint (`brew install actionlint`) so `npm run lint` works straight after `npm ci`; in CI the same
wrapper turns it into a hard failure, and `lint.yml` installs it.

### Secret scanning

[gitleaks](https://github.com/gitleaks/gitleaks) runs as a CI-only step in `lint.yml`, not as part of `npm run lint` —
contributors never need the binary. Two deliberate choices:

- **The CLI, not `gitleaks-action`.** The action gates on a `GITLEAKS_LICENSE` for organization-owned repositories and
  checks it _before_ scanning. Secrets are never exposed to workflows triggered from forked pull requests, so that gate
  fails every external contribution with an error the contributor cannot fix. The CLI needs no license.
- **`gitleaks dir .`, scanning the whole working tree.** The action scans only a pull request's own commit range, so a
  secret already on `main` would stop being reported. Scanning the tree keeps CI red until it is removed.

Exclusions live in `.gitleaks.toml`, which currently allowlists `dist/` — the generated ncc bundle inlines dependency
JSDoc, including an `@actions/core` example that reads as an API key.
