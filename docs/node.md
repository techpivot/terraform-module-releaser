# Node.js Version Policy

**One Node major everywhere — the GitHub Actions runtime major (currently 24).**

| Reference                                        | Value                       | Held there by                             |
| ------------------------------------------------ | --------------------------- | ----------------------------------------- |
| `action.yml` → `runs.using` (production runtime) | `node24`                    | GitHub — the only runtime the runner has  |
| `package.json` → `engines.node`                  | `>=24`                      | The runtime — its major is the floor      |
| `@types/node`                                    | `^24`                       | The runtime — the compile-time API guard  |
| `tsconfig.json` → `target`                       | `ES2024`                    | The runtime — the syntax its V8 can parse |
| `tsconfig.json` → `lib`                          | `ES2025`                    | The runtime — the built-ins its V8 has    |
| `.node-version` (local dev + CI)                 | `24`                        | Policy — parity with the runtime          |
| Devcontainer image                               | `javascript-node:24-trixie` | Policy — parity with the runtime          |

The runtime declared in `action.yml` is the anchor: it is what GitHub actually executes, so every other reference pins
to its major. Development, CI, and consumers all run the same Node line — what you test is exactly what ships — chosen
for simplicity and dev/prod parity over chasing the newest line. The whole set moves together, as a breaking major
release, only when GitHub ships a new runtime. `__tests__/devcontainer.test.ts` enforces the alignment; the upgrade
checklist lives in the [node-versioning skill](../.claude/skills/node-versioning/SKILL.md).

## How GitHub executes this action

When a downstream repository uses `techpivot/terraform-module-releaser@v2`, the GitHub Actions runner:

1. Never runs `npm install` — `package.json`, `package-lock.json`, and dependency resolution are ignored entirely
1. Reads `action.yml` and boots the runtime declared there (`runs.using: node24`), a Node build shipped with the runner
   itself
1. Executes the pre-compiled bundle at `dist/index.js` directly on that runtime

Everything a consumer runs was decided at bundle time (`npm run package` via `@vercel/ncc`). The runner's `node24` is
the single hard requirement the published artifact must satisfy, and `package.json` → `engines.node: ">=24"` mirrors it.

## Runtime background (facts as of December 2026)

- The runner ships its own Node build under `<runner_root>/externals/` — runner v2.338.2 bundles Node 24.22.1 for
  `node24`. **`node24` is the only runtime left**: Node 20
  [stopped being available on 2026-09-23](https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions/).
  The runner still accepts `node12`, `node16`, and `node20` in `runs.using` so that old actions keep loading, but runs
  them on Node 24, and its next release stops bundling Node 20 altogether
  ([actions/runner#4836](https://github.com/actions/runner/pull/4836))
- **No `node26` runtime exists.** The runner rejects any other `runs.using` value when it loads the action, and the
  request to add one ([actions/runner#4871](https://github.com/actions/runner/issues/4871)) has no maintainer response.
  Past runtimes arrived two years apart (`node12` → `node16` → `node20` → `node24`), but GitHub has announced no
  successor, so plan around none. This project cannot move past 24 until GitHub ships a newer runtime
- Node release lines: **24 "Krypton"** — Maintenance LTS since 2026-10-20, end-of-life 2028-04-30 (the line everything
  here runs); **26 "Lithium"** — Active LTS since 2026-10-28, end-of-life 2029-04-30 (no Actions runtime exists for it).
  26 is the last line on the old schedule:
  [from Node 27](https://nodejs.org/en/blog/announcements/evolving-the-nodejs-release-schedule) there is one major a
  year, released each April and promoted to LTS each October, so "even lines are the LTS lines" stops being true
- The official [@tsconfig/node24](https://github.com/tsconfig/bases) base sets `target: "es2024"` — this repository's
  tsconfig matches that target. Two settings differ deliberately: the module settings, because `@vercel/ncc` bundles the
  output, and `lib`, which is the dated `ES2025` rather than the base's `ESNext.*` list (see
  [The `lib` setting](#the-lib-setting))
- GHES: `node24` actions require GitHub Enterprise Server 3.16+ with runners v2.327.1 or newer; GHES 3.19+ already
  enforces a compatible minimum runner version (2.328.0)

## Failure modes the policy prevents

When development runs a newer Node than the production runtime, two silent failures become possible:

- **Missing globals / API errors**: Code using APIs the runtime doesn't have bundles cleanly and passes every test on
  the newer local Node, then throws fatal `ReferenceError`/`TypeError` on consumers' runners
- **Syntax errors**: A tsconfig `target` past what the runtime's V8 parses fails instantly at load time on every
  consumer

Parity closes both twice over: `npm run lint:types` rejects post-runtime APIs statically (the `@types/node` pin), and
the test suite executes on the runtime's own line anyway.

## The guards

1. **`@types/node` pinned to the runtime major (`^24`)** — the compiler only knows the API surface the runner actually
   has, so post-runtime APIs fail `npm run lint:types` the moment they are written
1. **`engines.node` floor equals the runtime major (`>=24`)** — declares the true support floor to contributors and
   tooling, and keeps the `@types/node` pin honest (a higher floor would legitimize newer typings)
1. **tsconfig `target` bounded by the runtime** — `ES2024`, per the official `@tsconfig/node24` base; raise it only when
   the runtime moves
1. **tsconfig `lib` set to a dated edition** — `ES2025`: the built-ins Node 24's V8 has, without the browser typings the
   compiler adds by default and without `ESNext` names (see [The `lib` setting](#the-lib-setting))
1. **`__tests__/devcontainer.test.ts`** — asserts the whole set shares the runtime major (`runs.using` ↔ `engines` ↔
   `@types/node` ↔ `.node-version` ↔ devcontainer image tag), that the devcontainers `node` feature is absent, and that
   `lib` is exactly the dated edition recorded for the runtime major — not left out, not `ESNext`, and neither an older
   nor a newer edition
1. **Dependabot ignore for `@types/node` majors** (`.github/dependabot.yml`) — the exclusion that keeps parity
   low-maintenance: minor/patch type updates flow automatically; the major only moves with the runtime bump

## Why `engines.node` must not exceed the runtime major

- **Type-safety erasure**: A floor above the runtime major invites matching newer `@types/node`, letting the compiler
  accept APIs that crash on the runner — silently converting compile-time errors into production crashes
- **Contributor friction**: A floor above the runtime major blocks `npm ci` and local test runs for contributors whose
  machines can build and run this project fine

## The `lib` setting

The type checker cannot see the machine the code will run on. It works from a list of what exists, and `tsconfig.json`
fills that list from two places: `types` (`@types/node`) supplies Node's own APIs, and `lib` supplies the JavaScript
built-ins — plus, when `lib` is left out, a complete web browser. `lib` only affects type checking: `dist/` is
byte-identical whatever it is set to.

`lib` is `["ES2025"]` for three reasons:

- **Explicit, because the default is wrong for an action.** With no `lib`, TypeScript adds the DOM typings, and the
  checker accepts 863 browser globals the runner does not have. That covers `window` and `document`, but also plain
  words such as `name`, `status`, `event`, and `origin`, so a missed rename type-checks and then throws `ReferenceError`
  on the runner
- **`ES2025`, because that is what Node 24 has.** Every Node 24 release runs V8 13.6, which has every built-in in the
  2025 edition: the `Set` methods, the iterator helpers, `Promise.try`, `RegExp.escape`, `Intl.DurationFormat`. The 2024
  default rejected all of them
- **Dated, because `ESNext` names move.** An `ESNext.*` entry means the newest proposals the installed TypeScript knows,
  so it widens when TypeScript updates. The official `@tsconfig/node24` list dates from TypeScript 5.8, where
  `ESNext.Collection` meant the `Set` methods. In TypeScript 6.0 the same name also declares
  `Map.prototype.getOrInsert`, which Node 24 does not have: the checker accepts it and the runner throws `TypeError`. A
  dated name can only ever mean its own edition

What this gives up: `Array.fromAsync` and `Error.isError` stay rejected although Node 24 has them, because they are 2026
features that TypeScript 6.0 offers only under `ESNext`; and `WebAssembly` loses its types, because TypeScript declares
them only in the DOM typings. Nothing here uses any of them.

The compiler's own error messages suggest undoing this: `include 'dom'` for a browser global, `'esnext' or later` for a
newer built-in. Do neither — the guard test fails on both. It also fails on any other dated edition: an older one would
reject built-ins the runner has, and a newer one would accept built-ins it lacks. Checked in December 2026 with
TypeScript 6.0.3 on Node 24.22.1; the [node-versioning skill](../.claude/skills/node-versioning/SKILL.md) has the probe
that re-checks it.

## Development environment

- **`.node-version`** holds a bare major (`24`). `actions/setup-node` (`node-version-file:`), `nvm`, and `fnm` all
  resolve a bare major to the newest release of that line, so dev and CI stay current within 24.x with zero churn in
  this file
- **Devcontainer** uses `mcr.microsoft.com/devcontainers/javascript-node:24-trixie` — Node is baked into the image (no
  install step at container build). The runtime-major tag is also the image line's default (`latest` points at the
  24-trixie variant), so its base layers are the most commonly cached — the fastest pull in the tag set. Patch level
  advances when Microsoft rebuilds the image, but only once the host has pulled the new build: **Rebuild Container**
  reuses the locally cached tag, so run `docker pull mcr.microsoft.com/devcontainers/javascript-node:24-trixie` on the
  host first
- **npm cache volume**: both `node_modules/` and `~/.npm` live in named volumes, so `npm ci --prefer-offline` after a
  rebuild is mostly a local copy instead of a full re-download
- **All other dependencies** float to latest through dependabot's weekly minor/patch groups; the only majors held back
  are `@types/node` (to the runtime) and `typescript` (frozen on 6.x) — see
  [Dependencies held back on purpose](development.md#dependencies-held-back-on-purpose)

### Do not add the devcontainers `node` feature

The `javascript-node` image is built on the official `node` image, so its Node lives in `/usr/local/bin`. It also ships
nvm, with `/usr/local/share/nvm/current/bin` placed first on `PATH`. The `ghcr.io/devcontainers/features/node` feature
installs through that nvm, so its Node lands in front of the image's and silently shadows it — matching neither the
image tag nor `.node-version`, with no error anywhere. The guard test fails the build if the feature reappears.

## Developing on a newer Node than the runtime

Node 26 became the Active LTS line in October 2026 while the runtime stayed on 24, so the question comes up. The "Held
there by" column of the version map answers it:

- **Five rows cannot move.** `runs.using`, `engines.node`, `@types/node`, and the tsconfig `target` and `lib` describe
  what consumers' runners execute. Raising any of them ships code the runner cannot run, however new the development
  machine is. `@types/node` in particular follows the runtime, not the local Node — `npm outdated` lists it until GitHub
  ships a new runtime, and that is expected
- **Two rows are a choice.** `.node-version` and the devcontainer image can run a newer line — 26 today, a later one in
  future — and nothing breaks if they do. Checked in December 2026 on GitHub-hosted runners: on Node 26 the type check,
  lint, format check, and full test suite (100% coverage) all passed, and `npm run package` produced a `dist/`
  byte-identical to the Node 24 build

**Decided in December 2026: development and CI stay on 24.** Nothing in the toolchain needs Node 26, so moving gains
nothing yet, and on a newer line the test suite would stop running on the Node that ships unless CI gained a second leg
for it. Revisit when a tool starts requiring a newer Node, or when GitHub announces the next runtime.

Moving later is a small change, not a migration:

1. Set `.node-version` and the devcontainer image tag (with its `name` label) to the new major
1. Add a `test.yml` leg pinned to the runtime's major — every workflow reads `.node-version`, so without that leg
   nothing would still execute on the Node that ships
1. Re-run the bundle comparison from the skill: `release-start.yml` builds `dist/` on the `.node-version` line too. The
   December 2026 check found the bundle identical on both lines; confirm it still is before releasing from a newer one
1. Relax the parity assertion in `__tests__/devcontainer.test.ts` from "equals the runtime major" to "is at least the
   runtime major"
1. Leave the five runtime rows where they are, and update this page, the skill's guardrail, and `CONTRIBUTING.md`

A contributor can already use a newer Node on their own machine without any of that: `engines.node` is a floor, not a
pin.

## Changing versions

There is exactly one upgrade path: when GitHub ships a new action runtime, every reference in the version map moves
together in a breaking major release — full protocol in the
[node-versioning skill](../.claude/skills/node-versioning/SKILL.md). The same skill lists the upstream checks that show
whether a new runtime exists and that refresh the dated facts above.
