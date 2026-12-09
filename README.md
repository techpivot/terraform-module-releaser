# Terraform Module Releaser

<sup><b>A GitHub Action for managing Terraform modules in GitHub monorepos, automating versioning, releases, and
documentation.</b></sup>

[![Latest GitHub Release](https://img.shields.io/github/release/techpivot/terraform-module-releaser.svg?style=flat)][1]
[![GitHub Marketplace](https://img.shields.io/badge/marketplace-terraform--module--releaser-blue?logo=github&style=flat)][2]
![CI](https://github.com/techpivot/terraform-module-releaser/actions/workflows/ci.yml/badge.svg?event=pull_request)
[![Lint](https://github.com/techpivot/terraform-module-releaser/actions/workflows/lint.yml/badge.svg)][3]
[![CodeQL](https://github.com/techpivot/terraform-module-releaser/actions/workflows/codeql.yml/badge.svg)][4]
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=terraform-module-releaser&metric=alert_status)][5]
[![Coverage](./assets/coverage-badge.svg)](./assets/coverage-badge.svg)

[1]: https://github.com/techpivot/terraform-module-releaser/releases/latest
[2]: https://github.com/marketplace/actions/terraform-module-releaser
[3]: https://github.com/techpivot/terraform-module-releaser/actions/workflows/lint.yml
[4]: https://github.com/techpivot/terraform-module-releaser/actions/workflows/codeql.yml
[5]: https://sonarcloud.io/summary/new_code?id=terraform-module-releaser

This action versions and releases Terraform modules that share one repository. On each pull request it determines which
modules changed and what release level their commits call for, and posts that plan as a comment. When the pull request
merges, it creates a Git tag and GitHub release for each changed module, comments with the result, and generates a wiki
page per module with a usage example, terraform-docs output, and a changelog. Works on GitHub.com and GitHub Enterprise
Server (GHES).

<p align="center">
  <a href="https://github.com/sponsors/TechPivot">
    <img alt="GitHub Sponsors" src="https://img.shields.io/github/sponsors/TechPivot?style=flat&logo=github&label=Looking%20For%20Sponsors%F0%9F%A4%8D&labelColor=bf3989" style="height:42px" />
  </a>
</p>

## 🚀 Features

- **Per-module tags** – Each tag contains only that module's directory, so Terraform fetches the module rather than the
  whole repository.
- **Commit-driven versioning** – The release level (major, minor, patch) comes from commit messages, and optionally the
  pull request title, using [Conventional Commits](https://www.conventionalcommits.org/) or configurable keywords.
- **Wiki generation** – One wiki page per module with a usage example, terraform-docs output, and a changelog.
- **Release automation** – Creates tags, GitHub releases, and pull request comments.
- **Orphan cleanup** – Removes tags and releases of modules that have been deleted.
- **GitHub only** – No external services; everything lives in your repository, on GitHub.com or GHES.
- **Zero configuration** – Works with no inputs; every behavior can be tuned through [inputs](#input-parameters).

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

GitHub has no API to enable or initialize a wiki, so do this once by hand (skip it if you set `disable-wiki: true`):

1. In the repository **Settings** tab, under **Features**, check **Wikis**
1. Open the **Wiki** tab and click **Create the first page**
1. Enter any title and content, then click **Save Page**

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

The defaults suit most repositories. See [Input Parameters](#input-parameters) to customize.

## GitHub Enterprise Server (GHES) Support

The action reads the server and API URLs from the runner environment, so it works on GHES with no extra configuration.
Tags, releases, and wiki generation behave the same as on GitHub.com. Set `use-ssh-source-format: true` if your instance
uses SSH Git URLs.

### GHES Requirements

- GitHub Enterprise Server 3.16 or later, with Actions runner v2.327.1 or later — required for the `node24` runtime this
  action declares (GHES 3.19+ enforces a compatible minimum runner version automatically)
- Wikis enabled on the instance (contact your administrator if they are disabled)

## Permissions

The action authenticates with the workflow's
[`GITHUB_TOKEN`](https://docs.github.com/en/actions/security-for-github-actions/security-guides/automatic-token-authentication)
by default (see the `github_token` input). The workflow needs two permissions:

- `contents: write` to push tags, create releases, and push wiki changes
- `pull-requests: write` to comment on pull requests

Missing permissions surface as 403 errors. For public repositories, enable **Restrict editing to users in teams with
push access only** in the wiki settings so that only people with push access can edit the generated pages; the action
still writes through the workflow token. See [SECURITY.md](./SECURITY.md) for guidance on token handling.

## Directory Structure Best Practices

- Do not nest one module inside another module's directory. Group modules with plain directories and keep each module in
  its own leaf directory.
- Use a top-level directory per provider (`aws`, `azure`, `null`) with one directory per module, named for the resource
  it manages:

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

## Input Parameters

Every input has a default, so none are required.

| Input                            | Description                                                                                                                                                                                                                                                                                                                                                                                                 | Default                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `semver-mode`                    | How version bumps are determined from commit messages. `conventional-commits` parses messages per the [Conventional Commits](https://www.conventionalcommits.org/) spec using [`conventional-commits-parser`](https://www.npmjs.com/package/conventional-commits-parser). `keywords` matches substrings from the `*-keywords` inputs (legacy behavior).<br><sub>[Details](#conventional-commits-mode)</sub> | `conventional-commits`                            |
| `major-keywords`                 | Keywords that indicate a major release. `keywords` mode only.                                                                                                                                                                                                                                                                                                                                               | `major change,breaking change`                    |
| `minor-keywords`                 | Keywords that indicate a minor release. `keywords` mode only.                                                                                                                                                                                                                                                                                                                                               | `feat,feature`                                    |
| `patch-keywords`                 | Keywords that indicate a patch release. `keywords` mode only.                                                                                                                                                                                                                                                                                                                                               | `fix,chore,docs`                                  |
| `default-semver-level`           | Release level (`patch`, `minor`, or `major`) used when nothing matches a rule of the active mode: none of a module's commits and, with `analyze-pr-title`, not the pull request title either. Any match takes precedence, even a lower one.                                                                                                                                                                 | `patch`                                           |
| `analyze-pr-title`               | Also analyze the pull request title, as one more commit message for every module the pull request changes. Suits squash-merge workflows where the title is the source of truth.<br><sub>[Details](#using-the-pull-request-title)</sub>                                                                                                                                                                      | `false`                                           |
| `default-first-tag`              | Version for a module's first release, as `v#.#.#` or `#.#.#`.                                                                                                                                                                                                                                                                                                                                               | `v1.0.0`                                          |
| `terraform-docs-version`         | [terraform-docs](https://github.com/terraform-docs/terraform-docs/releases) version used to generate wiki documentation.                                                                                                                                                                                                                                                                                    | `v0.21.0`                                         |
| `delete-legacy-tags`             | Remove tags and releases of modules that no longer exist.                                                                                                                                                                                                                                                                                                                                                   | `true`                                            |
| `disable-wiki`                   | Skip wiki generation.                                                                                                                                                                                                                                                                                                                                                                                       | `false`                                           |
| `wiki-sidebar-changelog-max`     | Number of changelog entries shown per module in the wiki sidebar.                                                                                                                                                                                                                                                                                                                                           | `5`                                               |
| `wiki-usage-template`            | Multi-line template that replaces the "Usage" section of each module's wiki page. Supports variables such as `{{module_name}}` and `{{latest_tag}}`.<br><sub>[Details](#configuring-the-wiki-usage-template)</sub>                                                                                                                                                                                          | [See below](#configuring-the-wiki-usage-template) |
| `github_token`                   | Token for GitHub API and Git operations. The workflow token is injected automatically; override it only if you need a different identity.                                                                                                                                                                                                                                                                   | `${{ github.token }}`                             |
| `disable-branding`               | Omit the link to this action's repository at the bottom of pull request comments. Leaving it enabled supports the project.                                                                                                                                                                                                                                                                                  | `false`                                           |
| `module-path-ignore`             | Comma-separated glob patterns, relative to the repository root, of module paths to ignore entirely. Matching modules are never versioned, released, or documented.<br><sub>[Details](#understanding-the-filtering-options)</sub>                                                                                                                                                                            | `` (empty string)                                 |
| `module-change-exclude-patterns` | Comma-separated glob patterns, relative to each module directory, of files whose changes do not trigger a release.<br><sub>[Details](#understanding-the-filtering-options)</sub>                                                                                                                                                                                                                            | `.gitignore,*.md,*.tftest.hcl,tests/**`           |
| `module-asset-exclude-patterns`  | Comma-separated glob patterns, relative to each module directory, of files left out of the release asset. Does not affect versioning.<br><sub>[Details](#understanding-the-filtering-options)</sub>                                                                                                                                                                                                         | `.gitignore,*.md,*.tftest.hcl,tests/**`           |
| `use-ssh-source-format`          | Use SSH source URLs in generated wiki documentation (`git::ssh://git@github.com/owner/repo.git`) instead of HTTPS (`git::https://github.com/owner/repo.git`).                                                                                                                                                                                                                                               | `false`                                           |
| `tag-directory-separator`        | Character that joins directory path components in tag names: `/`, `-`, `_`, or `.` (for example `aws-s3-bucket-v1.0.0` with `-`).                                                                                                                                                                                                                                                                           | `/`                                               |
| `use-version-prefix`             | Include the `v` prefix on version tags (`v1.2.3` vs `1.2.3`). When `false`, a `v` in `default-first-tag` is stripped.                                                                                                                                                                                                                                                                                       | `true`                                            |
| `module-ref-mode`                | How wiki usage examples pin the module. `tag` uses the tag name (`?ref=aws/vpc/v1.1.3`). `sha` uses the commit SHA with the version as a trailing comment (`?ref=abc123def456 # v1.1.3`), which survives tag deletion and suits Renovate. Affects documentation only.                                                                                                                                       | `tag`                                             |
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
- Every pull request with module changes produces at least a PATCH release. Unlike some standalone tools, no commit type
  results in "no release".
- The Release Plan comment footnotes a version whose level did not come from the module's own commits: one that fell
  back to `default-semver-level`, or one set by the pull request title (see
  [Using the Pull Request Title](#using-the-pull-request-title)). The same notes appear in `keywords` mode.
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

With `analyze-pr-title: true`, the pull request title is analyzed as one more commit message for every module the pull
request changes, using the rules of the active `semver-mode`. This suits squash-merge workflows, where the title is what
lands on the default branch: a title of `feat!: drop provider v3` releases a major version of every changed module
without rewording a single commit.

```yml
- name: Terraform Module Releaser
  uses: techpivot/terraform-module-releaser@v2
  with:
    analyze-pr-title: true
```

- The highest level across the title and a module's commits wins, so the title never lowers a level that a commit
  matched. In the Release Plan comment, a footnote marks each version whose level the title set.
- `default-semver-level` applies only when neither the title nor any commit matches.
- The title never causes a release by itself. Modules the pull request did not change are not released.
- In `keywords` mode, a keyword matches anywhere in the title, ignoring case, so a plain-English title can match by
  accident. With the default keywords, "Defeat flaky plan output" is a minor release because it contains `feat`, and
  "Document non-breaking change to tags" is a major release because it contains `breaking change`. A `feat!:` title is
  only a minor release in this mode, because `!` has no meaning to keyword matching.
- The release always uses the title at merge time. The Release Plan comment shows the title as of the last workflow run,
  so it can lag behind an edited title until the next push. If that matters to you, adding `edited` to the workflow's
  `pull_request` types refreshes the plan on title edits; the workflow then also runs on description edits.

### Understanding the Filtering Options

All three inputs take comma-separated [minimatch](https://github.com/isaacs/minimatch) glob patterns. The implementation
is in [`src/utils/file.ts`](https://github.com/techpivot/terraform-module-releaser/blob/main/src/utils/file.ts).

- **`module-path-ignore`** excludes whole modules. A matching module is never versioned, released, or documented.
  Typical uses are example, test, and documentation directories that contain `.tf` files.
  - Patterns are relative to the workspace root, with no leading slash.
  - `dir/**` matches what is inside `dir` but not `dir` itself. To match both, use `dir,dir/**`.

  ```yaml
  module-path-ignore: "**/examples/**,**/test/**,root-modules"
  ```

- **`module-change-exclude-patterns`** lists files whose changes do not trigger a release. The files stay part of the
  module; they just do not force a version bump.
  - Patterns are relative to each module directory, not the workspace root.
  - Matching uses `matchBase: true`, so `*.md` matches a Markdown file in any subdirectory.

  ```yaml
  module-change-exclude-patterns: ".gitignore,*.md,docs/**,examples/**,*.tftest.hcl,tests/**"
  ```

  > **Warning**: Do not exclude `*.tf` files; they define the module and drive versioning.

- **`module-asset-exclude-patterns`** lists files left out of the release asset. Matching rules are the same as
  `module-change-exclude-patterns`. These patterns never affect whether a release happens, only what the asset contains.

  ```yaml
  module-asset-exclude-patterns: ".gitignore,*.md,examples/**,tests/**,*.tftest.hcl"
  ```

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

<!-- markdownlint-disable MD038 -->

| Variable                        | Description                                                                               | Example                                                             |
| ------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `{{module_name}}`               | Module name.                                                                              | `aws/s3-bucket`                                                     |
| `{{latest_tag}}`                | Latest Git tag for the module.                                                            | `aws/s3-bucket/v1.2.3`                                              |
| `{{latest_tag_version_number}}` | Version number of the latest tag, never prefixed with `v`.                                | `1.2.3`                                                             |
| `{{ref}}`                       | Tag name or commit SHA, depending on `module-ref-mode`.                                   | `aws/s3-bucket/v1.2.3` or `abc123def456`                            |
| `{{ref_comment}}`               | Version comment in `sha` mode; empty in `tag` mode.                                       | ` # v1.2.3`                                                         |
| `{{module_source}}`             | Git source URL with the `git::` prefix, in HTTPS or SSH form per `use-ssh-source-format`. | `git::ssh://git@github.com/techpivot/terraform-module-releaser.git` |
| `{{module_name_terraform}}`     | Module name with non-alphanumeric characters replaced by underscores, lowercased.         | `aws_s3_bucket`                                                     |

<!-- markdownlint-enable MD038 -->

### Hiding the No-Changes Release Plan Comment

By default every open pull request run posts a "Release Plan" comment, even when no module changed. Set
`hide-no-changes-pr-comment: true` to suppress it when the pull request has nothing to report, meaning all of the
following hold:

- No module needs a release.
- No tag or release cleanup is pending (only relevant when `delete-legacy-tags` is enabled).
- The wiki status check did not fail.

In that case, if no Release Plan comment exists yet, none is posted and nobody is emailed. If one already exists (for
example, an earlier push had module changes that were later removed), it is updated in place and minimized. Editing a
comment sends no new email, and the comment stays expandable.

When the pull request does have something to report, the comment is posted as usual, recreated at the bottom of the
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

On the `closed` event, `latestTag` in `changed-modules-map` is the version before this pull request and `releaseTag` is
the tag the release actually resolved to. Use `releaseTag` to reference the newly published version.

#### The `action` field (`closed` event only)

Releases are idempotent and self-healing, so a merge re-run does not always create a new version: it may find the module
already released, or recover a missing release onto an existing tag. Each `changed-modules-map` entry on the `closed`
event therefore carries an `action` field, and `releaseTag` always names a tag that exists:

| `action`    | Meaning                                                                       | `releaseTag`     |
| ----------- | ----------------------------------------------------------------------------- | ---------------- |
| `created`   | A new version was bumped, tagged, and released.                               | the new tag      |
| `recovered` | A missing release was created for a tag this pull request had already pushed. | the existing tag |
| `skipped`   | This pull request had already released this module; nothing was created.      | the existing tag |
| `none`      | Nothing was released for this module on this run.                             | `null`           |

Branch on `action` before treating `releaseTag` as newly published, for example to avoid re-publishing to a registry on
a workflow re-run:

```yaml
- name: Publish newly released modules
  run: |
    echo '${{ steps.release.outputs.changed-modules-map }}' \
      | jq -r 'to_entries[] | select(.value.action == "created") | .value.releaseTag'
```

On `opened` and `synchronize` runs there is no `action` field, and `releaseTag` is the version that _would_ be created.

## Terraform Docs Configuration

When generating wiki documentation for a module, the action looks for a `.terraform-docs.yml` file in this order and
uses the first one found:

1. The module directory
2. The `.config/` subdirectory of the module directory
3. Each parent directory and its `.config/` subdirectory, up to the workspace root

Your settings (`content`, `sections`, `settings`, …) are kept, with three exceptions: `formatter` is always set to
`markdown table`, and `output.file` and `output.mode` are overridden so the output routes into the wiki. Other `output`
keys, such as `template`, are preserved. Without a config file, terraform-docs defaults apply.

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

## Parsing Behavior

- Release levels follow [Semantic Versioning](https://semver.org/) and are derived from commit messages, using
  [Conventional Commits](https://www.conventionalcommits.org/) by default or keywords with `semver-mode: keywords`.
- Each module is versioned from only the commits that touched its directory, so one pull request can release several
  modules at different levels. The pull request title, when `analyze-pr-title` is enabled, is the one exception: it
  applies to every module the pull request changes.

## Notes

- The action runs only on the `pull_request` event. It records release state in pull request comments and release
  bodies, which persist, unlike workflow artifacts. Direct pushes to the default branch are not supported.
- Nothing leaves GitHub: module contents live in Git tags and GitHub releases rather than in an external service such as
  Amazon S3.

## License

The scripts and documentation in this project are released under the [MIT License](./LICENSE).

## Security

See [SECURITY.md](./SECURITY.md) for security practices and reporting guidelines.
