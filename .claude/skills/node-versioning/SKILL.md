---
name: node-versioning
description:
  Keeps every Node.js version reference — .node-version, devcontainer image, engines.node, @types/node, and the
  action.yml runtime — pinned to the same major, with tsconfig target and lib bounded by it. Use before touching any of
  them, and when asked whether Node, @types/node, or the devcontainer can be upgraded.
---

# Node.js Versioning

Canonical knowledge lives in [docs/node.md](../../../docs/node.md) — read it first. Alignment is enforced by
`__tests__/devcontainer.test.ts`; if that test fails, versions drifted.

Parity policy: every Node reference pins to the GitHub Actions runtime major (currently 24). Nothing moves independently
— the whole set advances together, as a breaking major release, when GitHub ships a new runtime.

## Version Map

| Reference                               | Value                    | Notes                                                 |
| --------------------------------------- | ------------------------ | ----------------------------------------------------- |
| `action.yml` → `runs.using`             | `node24`                 | The anchor — GitHub executes `dist/` on this          |
| `package.json` → `engines.node`         | `>=24`                   | Floor equals the runtime major                        |
| `@types/node`                           | `^24`                    | Same major — the compile-time guard                   |
| `tsconfig.json` → `target`              | `ES2024`                 | Bounded by the runtime's V8 (`@tsconfig/node24` base) |
| `tsconfig.json` → `lib`                 | `ES2025`                 | Dated edition the runtime's V8 has: no DOM, no ESNext |
| `.node-version`                         | `24`                     | Same major; bare major floats to the latest 24.x      |
| `.devcontainer/devcontainer.json` image | `javascript-node:24-...` | Tag major matches `.node-version`; update `name` too  |

## Staying Fresh Within the Line

Automatic, except for pulling the devcontainer image:

- `.node-version` holds a bare major, so `actions/setup-node`, nvm, and fnm resolve the newest 24.x automatically
- `@types/node` minors/patches arrive through dependabot's weekly dev group; only its semver-major is excluded
  (`.github/dependabot.yml`) until the runtime moves
- The devcontainer image tag picks up new Node patches whenever Microsoft rebuilds the image, once the host has pulled
  it. **Rebuild Container** reuses the cached tag, so run
  `docker pull mcr.microsoft.com/devcontainers/javascript-node:24-trixie` on the host first

## Checking Whether an Upgrade Is Possible

The question comes back whenever a new Node line goes LTS or `npm outdated` lists `@types/node`. Only check 1 can change
the answer; checks 2 to 5 refresh the dated facts in `docs/node.md`, and check 6 confirms that tsconfig `lib` still
matches the runtime. All of them run in the devcontainer.

```bash
# 1. Runtimes the runner accepts in `runs.using`. A new nodeXX here is the only trigger for a bump.
curl -fsSL https://raw.githubusercontent.com/actions/runner/main/src/Runner.Worker/ActionManifestManager.cs \
  | grep -o '"node[0-9]*"' | sort -u

# 2. Node builds the runner bundles: the exact version consumers execute.
curl -fsSL https://raw.githubusercontent.com/actions/runner/main/src/Misc/externals.sh \
  | grep -E '^NODE[0-9]+_VERSION='

# 3. Node release lines with their LTS, maintenance, and end-of-life dates.
curl -fsSL https://raw.githubusercontent.com/nodejs/Release/main/schedule.json \
  | jq 'with_entries(select(.key | test("^v(2[4-9]|3[0-9])$")))'

# 4. Devcontainer image: published version, which variant `latest` is, and the majors on offer.
curl -fsSL https://raw.githubusercontent.com/devcontainers/images/main/src/javascript-node/manifest.json \
  | jq '{version, latest: .build.latest, variants}'

# 5. Official tsconfig base for a major: the target to adopt at a bump, and the built-ins its lib list is after.
curl -fsSL https://raw.githubusercontent.com/tsconfig/bases/main/bases/node24.json

# 6. What tsconfig `lib` lets through. Expect exactly two errors: line 1 (`window`, a browser global) and line 3
#    (`getOrInsert`, newer than Node 24). An error on line 2 means lib has fallen behind the runtime.
printf '%s\n' 'window;' 'new Set([1]).union(new Set([2]));' 'new Map().getOrInsert(1, 1);' > src/zz-lib-probe.ts
npx tsc --noEmit; rm src/zz-lib-probe.ts
```

- No new `nodeXX` in check 1 means no: `runs.using`, `engines.node`, `@types/node`, and the tsconfig `target` and `lib`
  stay where they are, whatever Node has released. `docs/node.md` ("Developing on a newer Node than the runtime") covers
  why `.node-version` and the devcontainer do not move ahead on their own either
- A `nodeXX` on the runner's `main` is not yet a supported runtime — step 1 of the bump list below confirms it against
  GitHub's documentation. GitHub announces runtime changes on its
  [Actions changelog](https://github.blog/changelog/label/actions/)
- To try a newer line without touching the development environment, push a throwaway branch whose workflow runs the
  lint, test, and package scripts on a `node-version: [24, 26]` matrix and prints `sha256sum dist/*` for each leg.
  Identical hashes mean the bundle does not depend on the build machine's Node
- When a fact has changed, update the "facts as of" section of `docs/node.md` and its date

## Bumping Node (only when GitHub ships a new runtime — breaking major release)

1. Confirm the new `nodeXX` runtime exists and is supported:
   <https://docs.github.com/en/actions/reference/workflows-and-actions/metadata-syntax#runs-for-javascript-actions>
1. Move everything in one change: `action.yml` `runs.using`, `engines.node` floor, `@types/node` major, `.node-version`,
   and the devcontainer `image` tag + `name` label (verify the `javascript-node:<major>-<distro>` tag exists on
   mcr.microsoft.com first)
1. Review `tsconfig.json` against the new runtime's V8. Take `target` from the official `@tsconfig/nodeXX` base (check
   5). For `lib`, use the newest dated `ES20XX` edition the new Node line has in full — never the base's `ESNext.*`
   entries, which widen with every TypeScript update (`docs/node.md`, "The `lib` setting") — and record that edition for
   the new major in `LIB_EDITION_BY_RUNTIME_MAJOR` (`__tests__/devcontainer.test.ts`), which the guard test compares
   `lib` against. Then change line 3 of check 6 to a built-in the new runtime still lacks, and run it
1. Rebuild and validate: `npm run package && npm run test && npm run format:check && npm run lint` — the guard test
   fails until every reference agrees
1. Update `docs/node.md` (version map, runtime background, GHES minimums), `README.md` (GHES requirements),
   `CONTRIBUTING.md`, and `docs/development.md`
1. Ship as a major release; call out the runtime change and minimum GHES version in the notes

## Guardrails

- Never bump `.node-version` or the devcontainer image ahead of the runtime on your own — parity is the policy, and the
  guard test fails on drift. Moving them is possible (verified on Node 26) and was deferred in December 2026; it is the
  maintainer's decision, and `docs/node.md` ("Developing on a newer Node than the runtime") lists the steps
- Never add the `ghcr.io/devcontainers/features/node` feature — it installs a second Node through nvm, whose directory
  is first on `PATH`, so it silently shadows the Node built into the image
- Keep the dependabot `@types/node` semver-major exclusion; removing it reopens silent post-runtime API risk
- Never add `DOM` or an `ESNext` name to tsconfig `lib` to silence a type error, even though the compiler's own message
  suggests it — browser globals and post-runtime built-ins would type-check again and then throw on the runner. The
  guard test fails on both
