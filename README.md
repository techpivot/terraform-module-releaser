# Terraform Module Releaser

<sup><b>A GitHub Action for managing Terraform modules in GitHub monorepos, automating versioning, releases, and
documentation.</b></sup>

[![Latest GitHub Release](https://img.shields.io/github/release/techpivot/terraform-module-releaser.svg?style=flat)][1]
[![GitHub Marketplace](https://img.shields.io/badge/marketplace-terraform--module--releaser-blue?logo=github&style=flat)][2]
[![GitHub Stars](https://img.shields.io/github/stars/techpivot/terraform-module-releaser?style=flat&logo=github)][8]
[![Test](https://github.com/techpivot/terraform-module-releaser/actions/workflows/test.yml/badge.svg)][6]
[![E2E](https://github.com/techpivot/terraform-module-releaser/actions/workflows/e2e.yml/badge.svg)][7]
[![Lint](https://github.com/techpivot/terraform-module-releaser/actions/workflows/lint.yml/badge.svg)][3]
[![CodeQL](https://github.com/techpivot/terraform-module-releaser/actions/workflows/codeql.yml/badge.svg)][4]
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=terraform-module-releaser&metric=alert_status)][5]
[![Coverage](./assets/coverage-badge.svg)](./assets/coverage-badge.svg)

[1]: https://github.com/techpivot/terraform-module-releaser/releases/latest
[2]: https://github.com/marketplace/actions/terraform-module-releaser
[3]: https://github.com/techpivot/terraform-module-releaser/actions/workflows/lint.yml
[4]: https://github.com/techpivot/terraform-module-releaser/actions/workflows/codeql.yml
[5]: https://sonarcloud.io/summary/new_code?id=terraform-module-releaser
[6]: https://github.com/techpivot/terraform-module-releaser/actions/workflows/test.yml
[7]: https://github.com/techpivot/terraform-module-releaser/actions/workflows/e2e.yml
[8]: https://github.com/techpivot/terraform-module-releaser/stargazers

**[Getting Started](#getting-started)** · [Input Parameters](#input-parameters) ·
[Conventional Commits](#conventional-commits-mode) · [Filtering](#understanding-the-filtering-options) ·
[Outputs](#outputs) · [Demo](#demo)

Keep all your Terraform modules in one repository and still version, release, and document each one separately.

A Git tag applies to the whole repository, so modules in the same repository usually end up sharing one version: a
change to one module becomes a new version of all of them, and Terraform downloads the entire repository just to use a
single module. This action removes that limitation. Using the pull requests and commit messages you already write, it
gives each module its own tags, GitHub releases, and wiki documentation:

- **On every pull request**, it determines which modules changed and which version each one will get, then posts that
  release plan as a comment.
- **When the pull request is merged**, it creates a Git tag and GitHub release for each changed module, posts a comment
  with the results, and updates each module's wiki page with a usage example, terraform-docs output, and a changelog.

Releases are created only from pull requests. Direct pushes to the default branch are not supported.

Everything stays in GitHub. Module contents are stored in Git tags and GitHub releases instead of an external service
such as Amazon S3, so there is nothing extra to host and no additional authentication to set up. The action works on
both GitHub.com and GitHub Enterprise Server (GHES).

<p align="center">
  <a href="https://github.com/sponsors/TechPivot">
    <img alt="GitHub Sponsors" src="https://img.shields.io/github/sponsors/TechPivot?style=flat&logo=github&label=Looking%20For%20Sponsors%F0%9F%A4%8D&labelColor=bf3989" style="height:42px" />
  </a>
</p>

## 🚀 Features

- **Independent versions** – Each module gets its own tags and releases, and its version is based only on the commits
  that changed its directory. A single pull request can release several modules, each with its own version bump.
- **Lean downloads** – Each tag contains only one module's directory, so Terraform downloads just that module instead of
  the whole repository.
- **Versions from your commits** – Versions follow [Semantic Versioning](https://semver.org/). The release level (major,
  minor, or patch) is determined from commit messages, and optionally the pull request title, using
  [Conventional Commits](https://www.conventionalcommits.org/) or keywords you configure.
- **A release plan before you merge** – Every pull request gets a comment showing which modules will be released and the
  new version of each.
- **Wiki documentation** – Each module gets its own wiki page with a usage example, terraform-docs output, and a
  changelog.
- **Safe to re-run** – Each release records the pull request that created it, so re-running the workflow for a merged
  pull request never releases a module twice. A re-run also completes any release that was interrupted.
- **Automatic cleanup** – Removes tags and releases that no longer belong to any module, such as those left behind by
  deleted modules.
- **GitHub only** – There is no external storage or service to run. Everything lives in your repository, on GitHub.com
  or GHES.
- **Zero configuration** – Works without setting any inputs, and every behavior can be customized through
  [inputs](#input-parameters).

## Demo

The [Terraform Modules Demo](https://github.com/techpivot/terraform-modules-demo) repository shows the action running in
a monorepo:

- [**Pull Request - Initial**](https://github.com/techpivot/terraform-modules-demo/pull/1)
- [**Pull Request - Module Changes**](https://github.com/techpivot/terraform-modules-demo/pull/2)
- [**Wiki**](https://github.com/techpivot/terraform-modules-demo/wiki)
- [**Releases**](https://github.com/techpivot/terraform-modules-demo/releases)
- [**_More Pull Request Examples_**](https://github.com/techpivot/terraform-modules-demo/pulls?q=is%3Apr+is%3Aclosed)

## Screenshots

<p float="left" align="center">
  <img src="screenshots/wiki-sidebar.jpg"
    alt="Wiki Sidebar" style="width: 299px; height: auto; " />
  <img src="screenshots/pr-initial-module-release.jpg"
    alt="PR Initial Module Release" style="width: 619px; height: auto;" />
  <img src="screenshots/pr-separate-modules-updating.jpg"
    alt="PR Separate Modules Updating" style="width: 504px; height: auto;" />
  <img src="screenshots/wiki-changelog.jpg"
    alt="Wiki Changelog" style="width: 500px; height: auto;" />
  <img src="screenshots/wiki-usage.jpg"
    alt="Wiki Usage" style="width: 500px; height: auto;" />
  <img src="screenshots/module-contents-explicit-dir-only.jpg"
    alt="Module Contents Explicit Dir Only" style="width: 500px;" />
  <img src="screenshots/release-details.jpg"
    alt="Release Details" style="width: 500px; height: auto;" />
  <img src="screenshots/wiki-module-example.jpg"
    alt="Wiki Module Example" style="width: 500px; height: auto;" />
</p>

## Getting Started

### Step 1: Enable and Initialize GitHub Wiki

GitHub has no API for initializing a wiki, so you need to do this once manually (skip this step if you set
`disable-wiki: true`):

1. In the repository **Settings** tab, under **Features**, check **Wikis**
1. Open the **Wiki** tab and click **Create the first page**
1. Enter any title and content, then click **Save Page**

> **Note**: The action manages the entire wiki. Every merge replaces the wiki's contents with the generated pages, so
> any pages you wrote by hand are removed, including the one you create here. If you use the wiki for other content, set
> `disable-wiki: true`.

### Step 2: Configure the Action

Create `.github/workflows/terraform-module-releaser.yml`:

```yml
name: Terraform Module Releaser
on:
  pull_request:
    types: [opened, reopened, synchronize, closed] # Closed required
    branches:
      - main

permissions:
  contents: write # Required to push tags, create releases, and push to the wiki
  pull-requests: write # Required to comment on pull requests

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout code
        uses: actions/checkout@v7

      - name: Terraform Module Releaser
        uses: techpivot/terraform-module-releaser@v2
```

The defaults work well for most repositories. To change them, see [Input Parameters](#input-parameters).

### Step 3: Open a Pull Request

Make a change to a module and open a pull request. The action posts a comment with a release plan like this one:

| Module          | Type  | Latest Version | New Version | Release Details  |
| --------------- | ----- | -------------- | ----------- | ---------------- |
| `aws/vpc`       | minor | v1.1.0         | **v1.2.0**  | 📝 Changed Files |
| `aws/s3-bucket` | patch | v2.0.3         | **v2.0.4**  | 📝 Changed Files |

When you merge the pull request, the action creates the tags and releases, updates the wiki, and posts a comment with a
link to each release. A module that has never been released gets an initial release at `v1.0.0` (see
`default-first-tag`), regardless of its commit messages. This means the first merged pull request releases every module
in the repository.

> **Warning**: By default, the action deletes every tag and release in the repository that does not belong to a current
> module (`delete-legacy-tags`). This is how it cleans up after deleted modules, but it also deletes tags and releases
> that the action did not create. If your repository has other tags or releases that you want to keep, set
> `delete-legacy-tags: false`. Before you merge, the release plan lists everything that will be deleted.

### Step 4: Use a Released Module

Point `source` at your repository and pin `ref` to the module's tag:

```hcl
module "vpc" {
  source = "git::https://github.com/your-org/your-repo.git?ref=aws/vpc/v1.2.0"
}
```

A tag contains only that module's files, so the source does not need a subdirectory path. Each module's wiki page shows
this snippet with the current version filled in.

## GitHub Enterprise Server (GHES) Support

The action reads the server and API URLs from the runner environment, so it works on GHES with no extra configuration.
Tags, releases, and wiki generation work the same way as on GitHub.com. Set `use-ssh-source-format: true` if your
instance uses SSH Git URLs.

### GHES Requirements

- GitHub Enterprise Server 3.16 or later, with Actions runner v2.327.1 or later. Both are required for the `node24`
  runtime this action uses. GHES 3.19+ enforces a compatible minimum runner version automatically.
- Wikis enabled on the instance (contact your administrator if they are disabled)

## Permissions

The action authenticates with the workflow's
[`GITHUB_TOKEN`](https://docs.github.com/en/actions/security-for-github-actions/security-guides/automatic-token-authentication)
by default (see the `github_token` input). The workflow needs two permissions:

- `contents: write` to push tags, create releases, and push wiki changes
- `pull-requests: write` to comment on pull requests

A missing permission shows up as a 403 error. For public repositories, enable **Restrict editing to users in teams with
push access only** in the wiki settings so that only people with push access can edit the generated pages. The action
can still write to the wiki through the workflow token. See [SECURITY.md](./SECURITY.md) for guidance on token handling.

## Directory Structure Best Practices

- Do not put one module inside another module's directory. Use plain directories to group modules, and keep each module
  in its own leaf directory.
- Use one top-level directory per provider (`aws`, `azure`, `null`). Inside it, give each module its own directory,
  named after the resource it manages:

  ```shell
  ├── aws
  │   ├── vpc
  │   └── ec2
  ├── azure
  │   ├── resource-group
  │   └── storage-account
  └── null
      └── label
  ```

- If the repository holds more than modules, such as documentation or live configurations, keep the modules together in
  one directory and set `modules-directory` to it:

  ```shell
  ├── docs
  ├── environments
  │   └── prod
  └── modules
      ├── aws
      │   └── vpc
      └── null
          └── label
  ```

With `modules-directory: modules`, only directories below `modules` are modules, so `environments/prod` is not one, even
though it contains `.tf` files. The directory itself is left out of module names, tags, releases, and wiki pages:
`modules/aws/vpc` is released as `aws/vpc/v1.0.0`.

**Key details**

- The path is relative to the repository root, spelled exactly as it is there. It can be nested, such as
  `terraform/modules`. The run fails when there is no module below it, so that a typo cannot make every module look
  deleted.
- Only one directory can be set. Do not run the action twice to cover two directories: each run would delete the other
  one's tags and releases, because they belong to none of its own modules.
- `module-path-ignore` patterns are still relative to the repository root, such as `modules/aws/vpc/examples/**`.
- Wiki pages and the module names in the [outputs](#outputs) change to the short names. The paths in the outputs stay
  the same.

**In a repository that already has releases**

A module owns the tags with its current short name and those with its current full path. Versions continue from the
highest of them, and a module that keeps none starts over. Any other tag belongs to no module:

| Change                                        | Tags the module keeps    | Tags that belong to no module                 |
| --------------------------------------------- | ------------------------ | --------------------------------------------- |
| Set `modules-directory: modules`              | `modules/aws/vpc/v1.2.0` | Those of modules that are not below `modules` |
| Later: rename `modules`, in the input as well | `aws/vpc/v1.3.0`         | `modules/aws/vpc/v1.2.0`                      |
| Later: remove the input, or change it alone   | `modules/aws/vpc/v1.2.0` | `aws/vpc/v1.3.0`                              |

> **Warning**: With `delete-legacy-tags` enabled (the default), tags that belong to no module are deleted, together with
> their releases, when the next pull request merges. Before you merge, the release plan lists them.

- Setting the input releases nothing by itself. Each module gets its first short tag the next time it changes, such as
  `aws/vpc/v1.2.1` after `modules/aws/vpc/v1.2.0`.
- Modules can move into the directory in the pull request that sets the input. One that keeps its path, such as
  `aws/vpc` moving to `modules/aws/vpc`, also keeps its name, tags, and versions. One that does not, such as `infra/vpc`
  moving to `modules/vpc`, gets a new name and starts over. So does one that moves in an earlier pull request, or with a
  version of the action that does not know this input yet, because GitHub ignores unknown inputs.
- Make no other changes to the modules in that pull request. GitHub lists a moved file only under its new path, so
  earlier commits to the old one do not count toward the version.
- Check that no short name is in use already. Tags of a directory outside with the same path, such as `vpc` next to
  `modules/vpc`, or of another tool, such as `vpc-2.0.0`, count as releases of the module `vpc`. Its next version is
  then higher than theirs, and its wiki page can point to their code. To remove the releases of such a directory first,
  merge a pull request that adds it to `module-path-ignore`, and set `modules-directory` in the next one.
- If the action runs on several branches, set `delete-legacy-tags: false` on all of them until each has the same layout
  and this input. Every run deletes the tags that its own branch does not know.

## Input Parameters

Every input has a default, so none are required.

| Input                            | Description                                                                                                                                                                                                                                                                                                                                                                                                 | Default                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `semver-mode`                    | How version bumps are determined from commit messages. `conventional-commits` parses messages per the [Conventional Commits](https://www.conventionalcommits.org/) spec using [`conventional-commits-parser`](https://www.npmjs.com/package/conventional-commits-parser). `keywords` matches substrings from the `*-keywords` inputs (legacy behavior).<br><sub>[Details](#conventional-commits-mode)</sub> | `conventional-commits`                            |
| `major-keywords`                 | Keywords that indicate a major release. `keywords` mode only.                                                                                                                                                                                                                                                                                                                                               | `major change,breaking change`                    |
| `minor-keywords`                 | Keywords that indicate a minor release. `keywords` mode only.                                                                                                                                                                                                                                                                                                                                               | `feat,feature`                                    |
| `patch-keywords`                 | Keywords that indicate a patch release. `keywords` mode only.                                                                                                                                                                                                                                                                                                                                               | `fix,chore,docs`                                  |
| `default-semver-level`           | Release level (`patch`, `minor`, or `major`) used when nothing matches the rules of the active mode: none of a module's commits match and, with `analyze-pr-title` enabled, neither does the pull request title. Any match takes precedence over this default, even a lower one.                                                                                                                            | `patch`                                           |
| `analyze-pr-title`               | Also analyze the pull request title, treating it as one more commit message for every module the pull request changes. Useful for squash-merge workflows where the title is the source of truth.<br><sub>[Details](#using-the-pull-request-title)</sub>                                                                                                                                                     | `false`                                           |
| `default-first-tag`              | Version for a module's first release, as `v#.#.#` or `#.#.#`.                                                                                                                                                                                                                                                                                                                                               | `v1.0.0`                                          |
| `terraform-docs-version`         | [terraform-docs](https://github.com/terraform-docs/terraform-docs/releases) version used to generate wiki documentation.                                                                                                                                                                                                                                                                                    | `v0.21.0`                                         |
| `delete-legacy-tags`             | Delete tags and releases that do not belong to a current module, such as those of deleted modules. This applies to every tag and release in the repository, including ones the action did not create.                                                                                                                                                                                                       | `true`                                            |
| `disable-wiki`                   | Skip wiki generation.                                                                                                                                                                                                                                                                                                                                                                                       | `false`                                           |
| `wiki-sidebar-changelog-max`     | Number of changelog entries shown per module in the wiki sidebar.                                                                                                                                                                                                                                                                                                                                           | `5`                                               |
| `wiki-usage-template`            | Multi-line template that replaces the "Usage" section of each module's wiki page. Supports variables such as `{{module_name}}` and `{{latest_tag}}`.<br><sub>[Details](#configuring-the-wiki-usage-template)</sub>                                                                                                                                                                                          | [See below](#configuring-the-wiki-usage-template) |
| `github_token`                   | Token for GitHub API and Git operations. The workflow token is injected automatically; override it only if you need a different identity.                                                                                                                                                                                                                                                                   | `${{ github.token }}`                             |
| `disable-branding`               | Omit the link to this action's repository at the bottom of pull request comments. Leaving it enabled supports the project.                                                                                                                                                                                                                                                                                  | `false`                                           |
| `modules-directory`              | Directory that contains the modules, relative to the repository root, such as `modules` or `terraform/modules`. Only directories below it are modules, and its path is left out of their names, tags, and releases.<br><sub>[Details](#directory-structure-best-practices)</sub>                                                                                                                            | `` (empty string)                                 |
| `module-path-ignore`             | Comma-separated glob patterns, relative to the repository root, of module paths to ignore entirely. Matching modules are never versioned, released, or documented.<br><sub>[Details](#understanding-the-filtering-options)</sub>                                                                                                                                                                            | `` (empty string)                                 |
| `module-change-exclude-patterns` | Comma-separated glob patterns, relative to each module directory, of files whose changes do not trigger a release.<br><sub>[Details](#understanding-the-filtering-options)</sub>                                                                                                                                                                                                                            | `.gitignore,*.md,*.tftest.hcl,tests/**`           |
| `module-asset-exclude-patterns`  | Comma-separated glob patterns, relative to each module directory, of files left out of the module's release (the contents of its tag). Does not affect versioning.<br><sub>[Details](#understanding-the-filtering-options)</sub>                                                                                                                                                                            | `.gitignore,*.md,*.tftest.hcl,tests/**`           |
| `use-ssh-source-format`          | Use SSH source URLs in generated wiki documentation (`git::ssh://git@github.com/owner/repo.git`) instead of HTTPS (`git::https://github.com/owner/repo.git`).                                                                                                                                                                                                                                               | `false`                                           |
| `tag-directory-separator`        | Character that joins directory path components in tag names: `/`, `-`, `_`, or `.` (for example `aws-s3-bucket-v1.0.0` with `-`).                                                                                                                                                                                                                                                                           | `/`                                               |
| `use-version-prefix`             | Include the `v` prefix on version tags (`v1.2.3` vs `1.2.3`). When `false`, a `v` in `default-first-tag` is stripped.                                                                                                                                                                                                                                                                                       | `true`                                            |
| `module-ref-mode`                | How wiki usage examples pin the module. `tag` uses the tag name (`?ref=aws/vpc/v1.1.3`). `sha` uses the commit SHA with the version as a trailing comment (`?ref=abc123def456 # v1.1.3`), which keeps working if the tag is deleted and works well with Renovate. Affects documentation only.                                                                                                               | `tag`                                             |
| `pre-release`                    | Mark GitHub releases as pre-releases so they are never reported as the repository's "latest" release. Useful when other release tooling in the monorepo reads the latest release from the GitHub API.                                                                                                                                                                                                       | `false`                                           |
| `hide-no-changes-pr-comment`     | Suppress the "Release Plan" pull request comment when the pull request has nothing to report.<br><sub>[Details](#hiding-the-no-changes-release-plan-comment)</sub>                                                                                                                                                                                                                                          | `false`                                           |

### Conventional Commits Mode

With the default `semver-mode: conventional-commits`, each commit message is parsed as
`<type>[(scope)][!]: <description>`:

| Commit                                                                           | Release Level | Example                                         |
| -------------------------------------------------------------------------------- | ------------- | ----------------------------------------------- |
| `!` after the type or scope, or a `BREAKING CHANGE:` / `BREAKING-CHANGE:` footer | **MAJOR**     | `feat(api)!: drop old endpoints`                |
| `feat` type                                                                      | **MINOR**     | `feat: add new endpoint`                        |
| `fix` type, or any other type (`chore`, `docs`, `refactor`, …)                   | **PATCH**     | `fix(auth): token expiry`, `chore: update deps` |
| No `type:` prefix                                                                | No match      | `updated the thing`                             |

- Breaking-change markers are detected on any commit type.
- Across a module's commits, the highest matched level wins (MAJOR > MINOR > PATCH).
- Commits with no match are ignored. `default-semver-level` applies only when none of a module's commits match: with
  `default-semver-level: minor`, a pull request whose only matching commit is `fix: typo` still releases a patch.
- Every pull request that changes a module releases it at PATCH level or higher. Unlike some standalone tools, this
  action has no commit type that means "no release". Changes to files matched by `module-change-exclude-patterns` do not
  count.
- The Release Plan comment adds a footnote to any version whose level did not come from the module's own commits: either
  it fell back to `default-semver-level`, or the pull request title set it (see
  [Using the Pull Request Title](#using-the-pull-request-title)). The same footnotes appear in `keywords` mode.
- `major-keywords`, `minor-keywords`, and `patch-keywords` have no effect in this mode.

To change the fallback level:

```yml
- name: Terraform Module Releaser
  uses: techpivot/terraform-module-releaser@v2
  with:
    default-semver-level: minor
```

To use legacy keyword matching:

```yml
- name: Terraform Module Releaser
  uses: techpivot/terraform-module-releaser@v2
  with:
    semver-mode: keywords
    major-keywords: major change,breaking change
    minor-keywords: feat,feature
    patch-keywords: fix,chore,docs
```

### Using the Pull Request Title

With `analyze-pr-title: true`, the pull request title is treated as one more commit message for every module the pull
request changes, using the rules of the active `semver-mode`. This works well for squash-merge workflows, where the
title is what ends up on the default branch. For example, a title of `feat!: drop provider v3` releases a major version
of every changed module without rewording a single commit.

```yml
- name: Terraform Module Releaser
  uses: techpivot/terraform-module-releaser@v2
  with:
    analyze-pr-title: true
```

- The highest level across the title and a module's commits wins, so the title never lowers a level that a commit
  matched. In the Release Plan comment, a footnote marks each version whose level the title set.
- `default-semver-level` applies only when neither the title nor any commit matches.
- The title never causes a release on its own. A module that the pull request did not change is not released.
- In `keywords` mode, a keyword matches anywhere in the title, ignoring case, so a plain-English title can match by
  accident. With the default keywords, "Defeat flaky plan output" is a minor release because it contains `feat`, and
  "Document non-breaking change to tags" is a major release because it contains `breaking change`. A `feat!:` title is
  only a minor release in this mode, because `!` has no meaning to keyword matching.
- The release always uses the title at merge time. The Release Plan comment shows the title as of the last workflow run,
  so after a title edit it can be out of date until the next push. To refresh the plan when the title is edited, add
  `edited` to the workflow's `pull_request` types. The workflow then also runs when the description is edited.

### Understanding the Filtering Options

Three inputs control which directories are treated as modules, which changes release them, and which files a release
contains. They are easy to confuse, because they apply at different stages and their patterns are relative to different
directories:

| Input                            | What it decides                                           | Patterns are relative to | Default                                 |
| -------------------------------- | --------------------------------------------------------- | ------------------------ | --------------------------------------- |
| `module-path-ignore`             | Whether a directory is a module at all                    | The workspace root       | _(none)_                                |
| `module-change-exclude-patterns` | Whether a changed file counts toward releasing its module | Each module directory    | `.gitignore,*.md,*.tftest.hcl,tests/**` |
| `module-asset-exclude-patterns`  | Whether a file is included in its module's release        | Each module directory    | `.gitignore,*.md,*.tftest.hcl,tests/**` |

Each input takes a comma-separated list of [minimatch](https://github.com/isaacs/minimatch) glob patterns. Setting an
input **replaces** its default list, so repeat any default patterns you still want. The matching code is in
[`src/utils/file.ts`](https://github.com/techpivot/terraform-module-releaser/blob/main/src/utils/file.ts).

#### Pattern Rules Worth Knowing

- **Lists are split on commas.** Spaces around each pattern are trimmed. Brace patterns such as `*.{md,txt}` cannot be
  used; write `*.md,*.txt`.
- **Patterns are case-sensitive.** `*.md` does not match `README.MD`.
- **Wildcards skip dotfiles.** `*.hcl` does not match `.terraform.lock.hcl`, and `tests/**` does not match
  `tests/.gitkeep`. Name a dotfile explicitly, as the default `.gitignore` pattern does.
- **A directory name alone does not match its contents.** In the two exclude lists, write `docs/**`, not `docs` or
  `docs/`.
- **There is no re-include.** Every pattern is tested on its own, and one match is enough. A leading `!` does not bring
  a file back as it does in a `.gitignore` file; it inverts that one pattern, so `!*.tf` excludes every file that is not
  a `.tf` file.

#### `module-path-ignore`

The action treats every directory that directly contains a `.tf` file as a module. `module-path-ignore` removes
directories from that list. An ignored module is never versioned, released, or documented. Changes to its files are
ignored and do not count toward a parent module either. Use it for directories that contain `.tf` files but are not
modules you publish:

- Example configurations (`**/examples/**`)
- Test modules and fixtures (`**/test/**`)
- Documentation-focused modules (`**/docs/**`)
- Any other directory with Terraform files that should not be versioned, such as root modules kept in the same
  repository

If all your modules are below one directory, [`modules-directory`](#directory-structure-best-practices) excludes
everything else without a pattern.

**Key details**

- Patterns are matched against each module's path relative to the workspace root, such as `aws/vpc/examples/complete`.
  Do not begin a pattern with `/` or `./`, and do not end it with `/`.
- The whole path has to match. `examples` matches only a module at `examples` in the workspace root; `**/examples`
  matches a module at an `examples` directory at any depth.
- `dir` matches only a module located exactly at `dir`. `dir/**` matches only modules below `dir`, not `dir` itself. To
  cover both, use both patterns: `dir,dir/**`.
- Ignoring a module also ignores every module beneath it.
- Ignoring a nested directory does not remove its files from the parent module's release. To leave them out, also add a
  pattern to `module-asset-exclude-patterns`.

```yaml
module-path-ignore: "**/examples/**,**/test/**,legacy/network,environments/**"
```

This ignores every module below an `examples/` or `test/` directory, the module at `legacy/network` together with
anything beneath it, and every module below `environments/`.

> **Warning**: A module that was released before and is then ignored looks like a deleted module. With
> `delete-legacy-tags` enabled (the default), its existing tags and releases are deleted when the next pull request
> merges.

#### `module-change-exclude-patterns`

Lists the files whose changes should not trigger a release. The files remain part of the module, but a commit that
changes only these files does not count toward a release. Documentation, tests, and examples are typical choices.

**Key details**

- Patterns are matched against each file's path relative to its **module directory**, not the workspace root. For
  `aws/vpc/docs/guide.md` in the module `aws/vpc`, the path tested is `docs/guide.md`.
- A pattern without a `/` matches the file name at any depth (`matchBase: true`), so `*.md` matches both `README.md` and
  `docs/guide.md`.
- A pattern with a `/` has to match the whole path from the module directory. `tests/**` matches
  `tests/unit/main.tftest.hcl` but not `scripts/tests/run.sh`. Use `**/tests/**` to match at any depth.
- A commit that changes both excluded files and other files still counts, and is listed in the changelog.
- Excluding a file here does not remove it from the release. That is what `module-asset-exclude-patterns` is for.

**Common uses**

- Documentation (`*.md`, `docs/**`)
- Tests (`tests/**`, `*.tftest.hcl`)
- Examples (`examples/**`)
- Metadata files (`.gitignore`, `.gitattributes`)

```yaml
module-change-exclude-patterns: ".gitignore,*.md,docs/**,examples/**,*.tftest.hcl,tests/**"
```

> **Warning**: Never exclude `*.tf` files. They define the module and drive its versioning, and the action stops with an
> error if `*.tf` is in this list.

#### `module-asset-exclude-patterns`

Lists the files to leave out of a module's release. Omitting tests, examples, and documentation keeps the download
small.

**Key details**

- Patterns follow the same rules as `module-change-exclude-patterns`: relative to the **module directory**, with
  `matchBase: true`.
- The patterns are applied when the module's files are copied into its release. The copy includes every subdirectory,
  even one that is a separate module or is ignored by `module-path-ignore`.
- These patterns never affect whether a module is released, only what the release contains.
- With the defaults, a module's Markdown files (its `README.md` included) and its tests are not in the release.

**Common uses**

- Test directories and files (`tests/**`, `*.tftest.hcl`)
- Documentation the module does not need to function (`*.md`)
- Development-only files (`.gitignore`, `CHANGELOG.md`)
- Example code (`examples/**`)

```yaml
module-asset-exclude-patterns: ".gitignore,*.md,examples/**,tests/**,*.tftest.hcl"
```

> **Important**: Unlike `module-change-exclude-patterns`, these patterns only affect what goes into the release, not
> whether a release happens. `*.tf` is rejected in this list as well.

### Filtering Example: Modules with Examples and Tests

A common layout keeps runnable examples and tests inside each module:

```text
aws/vpc
├── main.tf
├── README.md
├── examples
│   └── complete
│       └── main.tf
└── tests
    └── default.tftest.hcl
```

Because `examples/complete` contains a `.tf` file, the action would release it as a module of its own. This
configuration keeps `aws/vpc` as the only module, releases it only for real changes, and leaves the examples and tests
out of what it publishes:

```yaml
module-path-ignore: "**/examples/**"
module-change-exclude-patterns: ".gitignore,*.md,*.tftest.hcl,tests/**,examples/**"
module-asset-exclude-patterns: ".gitignore,*.md,*.tftest.hcl,tests/**,examples/**"
```

- `module-path-ignore` stops `aws/vpc/examples/complete` from being released as a module.
- `examples/**` in `module-change-exclude-patterns` covers the files under `examples/` that still belong to `aws/vpc`,
  such as `examples/shared.tfvars`.
- `examples/**` in `module-asset-exclude-patterns` keeps the whole `examples/` directory out of the `aws/vpc` release.

The `tests/` directory needs nothing extra: it has no `.tf` files, so it is part of `aws/vpc`, and the default patterns
already cover it. If your tests include helper modules with their own `.tf` files, add `**/tests/**` to
`module-path-ignore` as well.

### Configuring the Wiki Usage Template

`wiki-usage-template` replaces the "Usage" section of each module's wiki page. The default is:

````yml
wiki-usage-template: |
  To use this module in your Terraform, refer to the below module example:

  ```hcl
  module "{{module_name_terraform}}" {
    source = "{{module_source}}?ref={{ref}}"{{ref_comment}}

    # See inputs below for additional required parameters
  }
  ```
````

Available variables:

| Variable                        | Description                                                                               | Example                                                             |
| ------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `{{module_name}}`               | Module name.                                                                              | `aws/s3-bucket`                                                     |
| `{{latest_tag}}`                | Latest Git tag for the module.                                                            | `aws/s3-bucket/v1.2.3`                                              |
| `{{latest_tag_version_number}}` | Version number of the latest tag, never prefixed with `v`.                                | `1.2.3`                                                             |
| `{{ref}}`                       | Tag name or commit SHA, depending on `module-ref-mode`.                                   | `aws/s3-bucket/v1.2.3` or `abc123def456`                            |
| `{{ref_comment}}`               | Version comment in `sha` mode; empty in `tag` mode.                                       | ` # v1.2.3`                                                         |
| `{{module_source}}`             | Git source URL with the `git::` prefix, in HTTPS or SSH form per `use-ssh-source-format`. | `git::ssh://git@github.com/techpivot/terraform-module-releaser.git` |
| `{{module_name_terraform}}`     | Module name with non-alphanumeric characters replaced by underscores, lowercased.         | `aws_s3_bucket`                                                     |

### Hiding the No-Changes Release Plan Comment

By default, every run on an open pull request posts a "Release Plan" comment, even when no module changed. Set
`hide-no-changes-pr-comment: true` to suppress it when the pull request has nothing to report, which means all of the
following are true:

- No module needs a release.
- No tag or release cleanup is pending (only relevant when `delete-legacy-tags` is enabled).
- The wiki status check did not fail.

In that case, if no Release Plan comment exists yet, none is posted and nobody is emailed. If one already exists (for
example, an earlier push had module changes that were later removed), it is updated in place and minimized. Editing a
comment sends no new email, and the comment stays expandable.

When the pull request does have something to report, the comment is posted as usual and recreated at the bottom of the
timeline. The post-merge release comment is never affected.

### Example Usage with Inputs

````yml
name: Terraform Module Releaser
on:
  pull_request:
    types: [opened, reopened, synchronize, closed] # Closed required
    branches:
      - main

permissions:
  contents: write # Required to push tags, create releases, and push to the wiki
  pull-requests: write # Required to comment on pull requests

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout code
        uses: actions/checkout@v7

      - name: Terraform Module Releaser
        uses: techpivot/terraform-module-releaser@v2
        with:
          semver-mode: conventional-commits
          default-semver-level: patch
          analyze-pr-title: false
          default-first-tag: v1.0.0
          terraform-docs-version: v0.21.0
          delete-legacy-tags: true
          disable-wiki: false
          wiki-sidebar-changelog-max: 10
          # modules-directory: modules # Only if all modules are below one directory
          module-path-ignore: path/to/ignore1,path/to/ignore2
          module-change-exclude-patterns: .gitignore,*.md,docs/**,examples/**,*.tftest.hcl,tests/**
          module-asset-exclude-patterns: .gitignore,*.md,*.tftest.hcl,tests/**
          use-ssh-source-format: true
          tag-directory-separator: /
          use-version-prefix: true
          module-ref-mode: tag
          pre-release: false
          hide-no-changes-pr-comment: false
          wiki-usage-template: |
            This is a custom wiki usage block that supports markdown.

            The following variables are supported:
            - {{module_name}}
            - {{latest_tag}}
            - {{latest_tag_version_number}}
            - {{ref}}
            - {{ref_comment}}
            - {{module_source}}
            - {{module_name_terraform}}

            ```hcl
            module "{{module_name_terraform}}" {
              source = "{{module_source}}?ref={{ref}}"{{ref_comment}}

              # See inputs below for additional required parameters
            }
            ```
````

## Outputs

| Output                 | Type     | Description                                                                                                                                  |
| ---------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `changed-module-names` | `string` | JSON array of module names that were changed in the current pull request                                                                     |
| `changed-module-paths` | `string` | JSON array of file system paths to the modules that were changed                                                                             |
| `changed-modules-map`  | `string` | JSON object mapping module names to their change details including current tag, release tag, release type, and (on merge) the `action` taken |
| `all-module-names`     | `string` | JSON array of all module names found in the repository                                                                                       |
| `all-module-paths`     | `string` | JSON array of file system paths to all modules in the repository                                                                             |
| `all-modules-map`      | `string` | JSON object mapping all module names to their details including path, latest tag, and latest tag version                                     |

### Example Output Structure

```json
{
  "changed-module-names": ["aws/vpc"],
  "changed-module-paths": ["/home/runner/work/my-repo/my-repo/aws/vpc"],
  "changed-modules-map": {
    "aws/vpc": {
      "path": "/home/runner/work/my-repo/my-repo/aws/vpc",
      "latestTag": "aws/vpc/v1.0.0",
      "releaseTag": "aws/vpc/v1.1.0",
      "releaseType": "minor",
      "action": "created"
    }
  },
  "all-module-names": ["aws/s3", "aws/vpc"],
  "all-module-paths": ["/home/runner/work/my-repo/my-repo/aws/s3", "/home/runner/work/my-repo/my-repo/aws/vpc"],
  "all-modules-map": {
    "aws/s3": {
      "path": "/home/runner/work/my-repo/my-repo/aws/s3",
      "latestTag": "aws/s3/v2.1.0",
      "latestTagVersion": "v2.1.0"
    },
    "aws/vpc": {
      "path": "/home/runner/work/my-repo/my-repo/aws/vpc",
      "latestTag": "aws/vpc/v1.0.0",
      "latestTagVersion": "v1.0.0"
    }
  }
}
```

When the pull request merges, `latestTag` in `changed-modules-map` is the module's latest tag at the start of the run:
the version before this pull request, unless the run is a re-run. `releaseTag` is the tag the release actually resolved
to; use it to reference the newly published version.

#### The `action` field (merged pull requests only)

Releases are idempotent and self-healing, so a merge re-run does not always create a new version: it may find the module
already released, or recover a missing release onto an existing tag. Each `changed-modules-map` entry therefore includes
an `action` field when the pull request merges. When `releaseTag` is set, it always names a tag that exists:

| `action`    | Meaning                                                                       | `releaseTag`     |
| ----------- | ----------------------------------------------------------------------------- | ---------------- |
| `created`   | A new version was bumped, tagged, and released.                               | the new tag      |
| `recovered` | A missing release was created for a tag this pull request had already pushed. | the existing tag |
| `skipped`   | This pull request had already released this module; nothing was created.      | the existing tag |
| `none`      | Nothing was released for this module on this run.                             | `null`           |

Check `action` before treating `releaseTag` as newly published, for example to avoid re-publishing to a registry on a
workflow re-run. This example assumes the action's step has `id: release`:

```yaml
- name: Publish newly released modules
  run: |
    echo '${{ steps.release.outputs.changed-modules-map }}' \
      | jq -r 'to_entries[] | select(.value.action == "created") | .value.releaseTag'
```

On every other run, including a pull request that is closed without merging, there is no `action` field, and
`releaseTag` is the version that _would_ be created.

## Terraform Docs Configuration

When generating wiki documentation for a module, the action looks for a `.terraform-docs.yml` file in this order and
uses the first one found:

1. The module directory
2. The `.config/` subdirectory of the module directory
3. Each parent directory and its `.config/` subdirectory, up to the workspace root

Your settings (`content`, `sections`, `settings`, …) are kept, with four exceptions: `formatter` is always set to
`markdown table`, `output.file` and `output.mode` are overridden so the output goes to the wiki, and `recursive` is
disabled because each module is documented separately. Other `output` keys, such as `template`, are preserved. Without a
config file, terraform-docs defaults apply.

### Terraform Docs Installation

Unless `disable-wiki` is `true`, the action downloads the terraform-docs release named by `terraform-docs-version` from
`terraform-docs.io` and installs it on the runner. If a pull request comment reports that the installation failed, check
that:

- `terraform-docs-version` is a full release tag such as `v0.21.0`.
- The runner can reach `https://terraform-docs.io`. Self-hosted and GHES runners often sit behind a proxy or firewall.
- On Linux, macOS, and FreeBSD, `curl`, `tar`, and `sudo` are available. The binary is moved to `/usr/local/bin`, which
  is why `sudo` is needed; job containers frequently ship without it.
- On Windows, PowerShell is available and the job can write to the Windows system directory.
- The runner's architecture is supported: `amd64` or `arm64` on any of these systems, or `arm` on Linux and FreeBSD.

## License

The scripts and documentation in this project are released under the [MIT License](./LICENSE).

## Security

See [SECURITY.md](./SECURITY.md) for security practices and reporting guidelines.
