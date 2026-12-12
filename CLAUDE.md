# Terraform Module Releaser

GitHub Action (TypeScript, strict, ESM) that automates versioning, releases, and wiki documentation for Terraform
modules in monorepos. Creates per-module Git tags, GitHub releases, PR comments, and wiki pages.

## Commands

```bash
npm run fix             # Format + autofix lint findings — run before committing
npm run format          # Biome format (TS/JS/JSON, Markdown, YAML); `format:check` to verify only
npm run lint            # All linters: lint:code, lint:types, lint:actions
npm run lint:types      # tsc --noEmit
npm run test            # Vitest + V8 coverage; real-API tests find a GitHub token themselves and fail without one
npm run test:watch      # Watch mode
npm run test:e2e        # Runs the built action in throwaway sandbox repos on GitHub; needs the e2e App key
npm run package         # Bundle dist/ via ncc
```

Scripts follow the
[ESLint package.json conventions](https://eslint.org/docs/latest/contribute/package-json-conventions): `lint*` analyzes,
`format*` rewrites, `:fix` autofixes, `:check` never mutates. `lint:actions` (actionlint) needs a binary that is not on
npm — it skips locally with an install hint and is enforced in CI. Secret scanning (gitleaks) is CI-only and is
deliberately not part of `npm run lint`.

## Stack

- TypeScript strict mode, ES modules; Biome formats and lints TS/JS/JSON, Markdown, and YAML (not ESLint or Prettier)
- TypeScript is frozen on 6.x — 7.x exposes no stable programmatic API and breaks `npm run package` via ncc's
  `ts-loader` ([vercel/ncc#1336](https://github.com/vercel/ncc/issues/1336)); `tsc` uses the CLI and Vitest never loads
  the compiler, so both miss it — run `npm run package` on any TypeScript major change (detail: `docs/development.md`)
- Node 24 everywhere by parity policy — `.node-version`, devcontainer, CI, and the `action.yml` runtime share the major;
  `@types/node` is pinned to it so post-runtime APIs fail typecheck (policy: `docs/node.md`)
- tsconfig `lib` is the dated `ES2025` — no DOM, no `ESNext` — so browser globals and built-ins newer than Node 24 fail
  typecheck; never widen it to silence an error (why: `docs/node.md`)
- `npm outdated` lists `typescript`, `@types/node`, and at times `@octokit/types` by design — the held-back table in
  `docs/development.md` says when each may move
- `@actions/core` + `@octokit` for GitHub integration; Vitest for tests
- Path aliases: `@/` → `src/`, `@/tests/` → `__tests__/`, `@/mocks/` → `__mocks__/`

## Code quality

SonarQube scans every PR (`sonar.yml`); write to these conventions up front rather than fixing findings after:

- Regexes must be linear-time — no adjacent quantifiers that can match the same characters (see `REVERT_PATTERN` in
  `src/commit-analyzer.ts` for the canonical fix pattern and its regression test)
- Prefer `??` over equivalent ternaries · `replaceAll` over global-regex `replace` · `.includes(x)` over equality
  `.some()` · one multi-argument `push()` over consecutive pushes · `node:path` joins (`win32.join` for Windows-only
  paths) over hand-escaped separators
- Never default a parameter to a non-empty object literal — take `options?` and spread it over inline defaults:
  `{ per_page: 100, page: 1, ...options }`
- Validate at the boundary: input parsing rejects bad values (e.g. non-integer number inputs) with the input name in the
  error, instead of letting them flow into config
- Keep GitHub API calls sequential — `await` inside a loop is deliberate there (GitHub asks clients not to make
  concurrent requests), so `typescript:S9382` is excluded for the API modules in `sonar-project.properties`

## Architecture

Runs on `pull_request` events with two flows: PR open/sync → parse modules, post release plan comment; PR merged →
create tagged releases (idempotent, self-healing), post summary comment, clean orphaned tags, generate wiki.

- `config` and `context` are Proxy-based lazy singletons — safe to import at module scope; config must initialize before
  context (context reads `config.githubToken`); both expose `clearForTesting()`
- `src/utils/` stays pure — no config/context imports; pass values as parameters. Service files (`wiki.ts`,
  `releases.ts`, …) may use the singletons and pass values down
- Types live in `src/types/*.types.ts`, re-exported via `src/types/index.ts`; constants in `src/utils/constants.ts`
- Naming: `get*` accessors · `generate*` producers that may do I/O · `render*` template/string assembly; camelCase
  functions/vars, PascalCase types, UPPER_SNAKE_CASE constants
- Wiki page names replace `/` with `∕` (U+2215) and `-` with `‒` (U+2012) — GitHub Wiki breaks on the real characters

Read the relevant doc before significant changes:

- `docs/architecture.md` — execution flow, module relationships, design decisions
- `docs/testing.md` — mock architecture, helpers, writing tests
- `docs/state-management.md` — release idempotency, PR markers, provenance, freshness guard
- `docs/tagging.md` — tag naming, normalization, orphan cleanup
- `docs/development.md` — CI/CD pipeline, tooling, release process
- `docs/node.md` — Node version policy: runtime parity, upgrade playbook, alignment guard

## Workflow

- Conventional Commits for commit messages and PR titles (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`,
  `build:`, `ci:`)
- Don't commit or push by default — stage changes and propose a Conventional Commit message in your response; the
  maintainer commits (GPG signing is interactive)
- Add or update tests with every code change
- Don't run `npm run test:e2e` by default — it takes minutes and creates real repositories on GitHub. Run it only after
  a very large refactoring, or when asked; `npm run test` is the check for everything else
- Test features with unit tests (`__tests__/*.test.ts`). Touch `__tests__/e2e/` only when a change adds or alters a core
  flow (release, plan comment, self-healing, cleanup, wiki) or depends on how GitHub, Git, or terraform-docs really
  behaves; never repeat a unit test there, so a feature has one place to update — see "What belongs in an end-to-end
  test" in `docs/testing.md`
- Adding e2e coverage: every sandbox repository costs setup time and GitHub requests, so first look for an existing
  scenario whose end state the new check can build on, and add it there as the next step. Start a new scenario only when
  that can't work — see "Structuring scenarios" in `docs/testing.md`
- In `__tests__/e2e/`, scenarios (`*.e2e.ts`) are the tests and `harness/` is only their machinery; keep scenarios out
  of `harness/`. The E2E check runs the pull request's own copy of both — see `__tests__/e2e/README.md`
- Changing action inputs touches several files in lockstep — use the `action-inputs` skill
- Node version references have strict alignment rules — use the `node-versioning` skill before touching `.node-version`,
  `engines.node`, `@types/node`, tsconfig `target`/`lib`, or `action.yml` `runs.using`
- `dist/` is generated by release automation only — never edit or commit it manually
- Ask before: adding dependencies, changing build config or tsconfig targets, modifying `.github/workflows/`
