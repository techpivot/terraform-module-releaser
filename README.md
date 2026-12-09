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

Simplify the management of Terraform modules in your monorepo with this **GitHub Action**. It automates module-specific
versioning and releases by creating proper Git tags and GitHub releases based on your commit messages. Each module
maintains independence while living in the same repository, with proper isolation for clean dependency management.
Additionally, the action generates a beautifully crafted wiki for each module, complete with readme information, usage
examples, Terraform-docs details, and a full changelog.

Compatible with both GitHub.com and GitHub Enterprise Server (GHES) – works seamlessly in cloud and on-premises
environments.

<p align="center">
  <a href="https://github.com/sponsors/TechPivot">
    <img alt="GitHub Sponsors" src="https://img.shields.io/github/sponsors/TechPivot?style=flat&logo=github&label=Looking%20For%20Sponsors%F0%9F%A4%8D&labelColor=bf3989" style="height:42px" />
  </a>
</p>

## 🚀 Features

- **Efficient Module Tagging** – Only includes module directory content, dramatically improving Terraform performance.
- **Smart Versioning** – Automatically determines release types (major, minor, patch) based on commit messages, and
  optionally the pull request title.
- **Comprehensive Wiki** – Generates beautiful documentation with usage examples, terraform-docs output, and full
  changelogs.
- **Release Automation** – Creates GitHub releases, pull request comments, and version tags with minimal effort.
- **Self-Maintaining** – Automatically removes tags from deleted modules, keeping your repository clean and organized.
- **100% GitHub Native** – No external dependencies or services required for modules or operation, everything stays
  within your GitHub ecosystem.
- **Zero Configuration** – Works out-of-the-box with sensible defaults for immediate productivity.
- **Flexible & Extensible** – Customizable settings to precisely match your team's specific workflow requirements.

## Demo

Check out our [Terraform Modules Demo](https://github.com/techpivot/terraform-modules-demo) repository for a practical
example of how to use this action in a monorepo setup. See real-world usage in action:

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
    alt="Wiki Module Example" style="width: 500px; height:" />
</p>

## Getting Started

### Step 1: Enable and Initialize GitHub Wiki

Before using this action, you'll need to enable the wiki feature for your repository:

1. Go to your repository's homepage
1. Navigate to the **Settings** tab
1. Under the **Features** section, check the **Wikis** option to enable GitHub Wiki
1. Click on the **Wiki** tab in your repository
1. Click **Create the first page** button
1. Add a simple title (like "Home") and some content
1. Click **Save Page** to initialize the wiki

> This initialization step is necessary because GitHub doesn't provide an API to programmatically enable or initialize
> the wiki.

### Step 2: Configure the Action

Add the following YAML to your `.github/workflows` directory:

#### terraform-module-releaser.yml

```yml
name: Terraform Module Releaser
on:
  pull_request:
    types: [opened, reopened, synchronize, closed] # Closed required
    branches:
      - main

permissions:
  contents: write # Required for to push tags, create release, and push changes to the wiki
  pull-requests: write # Required to comment on pull request

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout code
        uses: actions/checkout@v6

      - name: Terraform Module Releaser
        uses: techpivot/terraform-module-releaser@v2
```

This configuration provides an out-of-the-box solution that should work for most projects, as the defaults are
reasonably configured.

If you need to customize additional parameters, please refer to [Input Parameters](#input-parameters) section below.

## GitHub Enterprise Server (GHES) Support

This action is fully compatible with GitHub Enterprise Server deployments:

- **Automatic Detection**: The action automatically detects when running on GHES and adjusts API endpoints accordingly
- **Wiki Generation**: Full wiki support works on GHES instances with wiki features enabled
- **Release Management**: Creates releases and tags using your GHES instance's API
- **No Additional Configuration**: Works out-of-the-box on GHES without requiring special configuration
- **SSH Source Format**: Use the use-ssh-source-format parameter for GHES environments that prefer SSH-based Git URLs

### GHES Requirements

- GitHub Enterprise Server 3.16 or later, with Actions runners v2.327.1+ — required for the `node24` runtime this action
  declares (GHES 3.19+ enforces a compatible minimum runner version automatically)
- Wiki feature enabled on your GHES instance (contact your administrator if wikis are disabled)
- Appropriate permissions for the GitHub Actions runner to access repository features

## Permissions

Before executing the GitHub Actions workflow, ensure that you have the necessary permissions set for accessing pull
requests and creating releases.

- By default, this GitHub Action uses the
  [`GITHUB_TOKEN`](https://docs.github.com/en/actions/security-for-github-actions/security-guides/automatic-token-authentication)
  associated with the workflow. To properly comment on pull requests and create tags/releases, the workflow permission
  for `pull-requests` must be set to `"write"`.
- Additionally, the workflow permission for `contents` must also be set to `"write"` to allow the action to create tags
  and releases.
- For security considerations and best practices when using the `github_token`, please refer to the
  [Security Documentation](./security.md).
- Ensure the **Restrict editing to users in teams with push access only** setting is enabled for public repositories, as
  the GitHub Actions Bot can write to the wiki by default.

If the permissions are insufficient, the action may fail with a 403 error, indicating a lack of access to the necessary
resources.

## Directory Structure Best Practices

- Avoid placing nested Terraform modules within a sub-directory of another module, as this practice can lead to issues
  with dependency management and module separation. Instead, structure your repository with multiple levels of
  folders/directories to organize modules while keeping each Terraform module isolated within its dedicated directory.
  This approach promotes maintainability and helps ensure clarity across modules.

- We recommend structuring modules with a top-level namespace that is related to a major provider (e.g., `aws`, `azure`,
  or `null`). Within this namespace, use a nested directory to house the actual module with a name that corresponds
  closely to its intended purpose or resource. For example:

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

While the out-of-the-box defaults are suitable for most use cases, you can further customize the action's behavior by
configuring the following optional input parameters as needed.

| Input                            | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Default                                                                                                |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `semver-mode`                    | Controls how version bumps are determined from commits. Valid options: `conventional-commits` (default) or `keywords`. `conventional-commits` parses structured commit messages per the [Conventional Commits](https://www.conventionalcommits.org/) spec — powered by [`conventional-commits-parser`](https://www.npmjs.com/package/conventional-commits-parser). `keywords` uses keyword substring matching (legacy behavior). When set to `conventional-commits`, keyword inputs are ignored.<br><sub>[Read more here](#conventional-commits-mode)</sub> | `conventional-commits`                                                                                 |
| `major-keywords`                 | Keywords in commit messages (and the pull request title when `analyze-pr-title` is `true`) that indicate a major release. Only used when `semver-mode` is `keywords`.                                                                                                                                                                                                                                                                                                                                                                                       | `major change,breaking change`                                                                         |
| `minor-keywords`                 | Keywords in commit messages (and the pull request title when `analyze-pr-title` is `true`) that indicate a minor release. Only used when `semver-mode` is `keywords`.                                                                                                                                                                                                                                                                                                                                                                                       | `feat,feature`                                                                                         |
| `patch-keywords`                 | Keywords in commit messages (and the pull request title when `analyze-pr-title` is `true`) that indicate a patch release. Only used when `semver-mode` is `keywords`.                                                                                                                                                                                                                                                                                                                                                                                       | `fix,chore,docs`                                                                                       |
| `default-semver-level`           | The default semantic version level to use when a commit does not match any conventional commit types or configured keywords. Valid values: `patch`, `minor`, `major`. Only applies when NO commits match any rules. If any commit matches a rule, that matched level takes precedence.                                                                                                                                                                                                                                                                      | `patch`                                                                                                |
| `analyze-pr-title`               | Whether to also analyze the pull request title, using the active `semver-mode` rules, when determining each module's release type. The title applies to every module the pull request changes and never triggers a release on its own. The highest release type across the title and commits wins; `default-semver-level` applies only when neither matches. Useful for squash-merge workflows where the PR title is the source of truth. In `keywords` mode, `feat!:` alone is not a major bump.<br><sub>[Read more here](#behavior-notes)</sub>           | `false`                                                                                                |
| `default-first-tag`              | Specifies the default tag version                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `v1.0.0`                                                                                               |
| `terraform-docs-version`         | Specifies the terraform-docs version used to generate documentation for the wiki                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `v0.21.0`                                                                                              |
| `delete-legacy-tags`             | Specifies a boolean that determines whether tags and releases from Terraform modules that have been deleted should be automatically removed                                                                                                                                                                                                                                                                                                                                                                                                                 | `true`                                                                                                 |
| `disable-wiki`                   | Whether to disable wiki generation for Terraform modules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `false`                                                                                                |
| `wiki-sidebar-changelog-max`     | An integer that specifies how many changelog entries are displayed in the sidebar per module                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `5`                                                                                                    |
| `wiki-usage-template`            | A raw, multi-line string to override the default 'Usage' section in the generated wiki. Allows using variables like {{module_name}}, {{latest_tag}}, {{latest_tag_version_number}} and more.<br><sub>[Read more here](#configuring-the-wiki-usage-template)</sub>                                                                                                                                                                                                                                                                                           | [See action.yml](https://github.com/techpivot/terraform-module-releaser/blob/main/action.yml#L88-L100) |
| `disable-branding`               | Controls whether a small branding link to the action's repository is added to PR comments. Recommended to leave enabled to support OSS.                                                                                                                                                                                                                                                                                                                                                                                                                     | `false`                                                                                                |
| `module-path-ignore`             | Comma-separated list of module paths to completely ignore. Modules matching any pattern here are excluded from all versioning, releases, and documentation.<br><sub>[Read more here](#understanding-the-filtering-options)</sub>                                                                                                                                                                                                                                                                                                                            | `` (empty string)                                                                                      |
| `module-change-exclude-patterns` | Comma-separated list of file patterns (relative to each module) to exclude from triggering version changes. Lets you release a module but control which files inside it do not force a version bump.<br><sub>[Read more here](#understanding-the-filtering-options)</sub>                                                                                                                                                                                                                                                                                   | `.gitignore,*.md,*.tftest.hcl,tests/**`                                                                |
| `module-asset-exclude-patterns`  | A comma-separated list of file patterns to exclude when bundling a Terraform module for tag/release. Patterns follow glob syntax (e.g., `tests/\*\*`) and are relative to each Terraform module directory. Files matching these patterns will be excluded from the bundled output.                                                                                                                                                                                                                                                                          | `.gitignore,*.md,*.tftest.hcl,tests/**`                                                                |
| `use-ssh-source-format`          | If enabled, all links to source code in generated Wiki documentation will use SSH format (e.g., `git::ssh://git@github.com/owner/repo.git`) instead of HTTPS format (`git::https://github.com/owner/repo.git`)                                                                                                                                                                                                                                                                                                                                              | `false`                                                                                                |
| `tag-directory-separator`        | Character used to separate directory path components in Git tags. Supports `/`, `-`, `_`, or `.`                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `/`                                                                                                    |
| `use-version-prefix`             | Whether to include the 'v' prefix on version tags (e.g., v1.2.3 vs 1.2.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `true`                                                                                                 |
| `module-ref-mode`                | Controls how module usage examples reference versions in generated documentation. Valid values: `tag` or `sha`. When `tag` (default), examples use tag names (e.g., `?ref=aws/vpc-endpoint/v1.1.3`). When `sha`, examples use commit SHAs with tag as comment (e.g., `?ref=abc123def456 # aws/vpc-endpoint/v1.1.3`). Useful with Renovate for handling module removal scenarios where tags might be deleted. Note: Only affects documentation; tag/release creation unchanged.                                                                              | `tag`                                                                                                  |
| `pre-release`                    | Whether to mark created GitHub releases as pre-releases. When `true`, Terraform Module releases are flagged as pre-releases on GitHub, excluding them from being considered the "latest" release. Useful in monorepos where per-module releases may conflict with other release tooling that determines the latest release via the GitHub API.                                                                                                                                                                                                              | `false`                                                                                                |
| `hide-no-changes-pr-comment`     | Whether to suppress the "Release Plan" pull request comment when the pull request has nothing to report (no module changes, no pending tag/release cleanup, and the wiki check did not fail). When `true`, a fresh no-change pull request gets no comment (and therefore no email); an existing comment is updated in place and minimized/collapsed (an edit, so no new email). When the pull request has changes, the comment is posted as usual. <br><sub>[Read more here](#hiding-the-no-changes-release-plan-comment)</sub>                             | `false`                                                                                                |

### Conventional Commits Mode

By default (`semver-mode: conventional-commits`), version bumps are determined by parsing structured commit messages
following the [Conventional Commits specification](https://www.conventionalcommits.org/). Parsing is powered by
[`conventional-commits-parser`](https://www.npmjs.com/package/conventional-commits-parser).

**Quick option reference**

- `semver-mode`
  - `conventional-commits` (default): Uses structured commit parsing.
  - `keywords`: Uses `major-keywords`, `minor-keywords`, and `patch-keywords` substring matching.
- Breaking changes (`!` or `BREAKING CHANGE`) → MAJOR, and other valid conventional types → PATCH.

**Commit format:** `<type>[(scope)][!]: <description>`

#### Type-to-Release Mapping

| Commit Pattern                                      | Release Type | Example                                                 |
| --------------------------------------------------- | ------------ | ------------------------------------------------------- |
| `BREAKING CHANGE:` footer or `!` after type         | **MAJOR**    | `feat!: drop Node 16`, `fix: x\n\nBREAKING CHANGE: ...` |
| `feat` type                                         | **MINOR**    | `feat: add new endpoint`, `feat(api): add OAuth`        |
| `fix` type                                          | **PATCH**    | `fix: resolve null pointer`, `fix(auth): token expiry`  |
| Any other valid type (`chore`, `docs`, `refactor`…) | **PATCH**    | `chore: update deps`, `docs: update README`             |

#### Breaking Change Notation

Breaking changes can be indicated in two ways per the Conventional Commits v1.0.0 specification:

- **Exclamation mark (`!`)** after the type/scope in the header (e.g., `feat(api)!: drop old endpoints`). This is the
  preferred and most concise method.
- **`BREAKING CHANGE:` footer** in the commit body (e.g., `BREAKING CHANGE: The API structure has changed`). The
  `BREAKING-CHANGE:` variant (with hyphen) is also supported.

Both methods are always detected regardless of commit type.

#### Behavior Notes

- **Always a minimum PATCH**: Unlike standalone conventional-commit tools where some types produce no release, this
  action _always_ bumps at minimum PATCH because every PR with module changes must produce a release.
- **Fallback**: If a commit message does not conform to the conventional format (no recognized `type:` prefix), it is
  treated as unmatched and the `default-semver-level` is used as the fallback.
- **Highest wins**: When a PR has multiple commits, the highest-priority release type across all commits is used
  (MAJOR > MINOR > PATCH).
- **Pull request title**: With `analyze-pr-title: true`, the title is analyzed like an extra commit message for every
  module the PR changes. In this mode a squash-style title such as `feat!: drop provider v3` releases a major version
  without rewording commits. The highest release type across the title and commits wins, so the title never reduces a
  level matched by a commit. The `default-semver-level` fallback applies only when neither the title nor any commit
  matches, so a matching title takes precedence over it. The title never triggers a release for a module without
  changes. The release plan comment shows the title as of the last workflow run, so a title edited afterwards is not
  reflected until the next run; the release itself always uses the title at merge time.
- **Release plan footnotes**: The release plan comment footnotes a version whose release type did not come from the
  module's own commits. There are two cases: the pull request title set it (`analyze-pr-title`), or nothing matched a
  rule and `default-semver-level` was used. The same notes appear in `keywords` mode.
- **Breaking changes**: Both `!` after type/scope (e.g., `feat!:`, `fix(scope)!:`) and `BREAKING CHANGE:` /
  `BREAKING-CHANGE:` footers in the commit body are detected.
- **Keyword inputs ignored**: When `semver-mode` is `conventional-commits`, the `major-keywords`, `minor-keywords`, and
  `patch-keywords` inputs have no effect.

#### Example Configuration

Since `conventional-commits` is the default, no additional configuration is needed:

```yml
- name: Terraform Module Releaser
  uses: techpivot/terraform-module-releaser@v2
```

To customize the fallback level:

```yml
- name: Terraform Module Releaser
  uses: techpivot/terraform-module-releaser@v2
  with:
    default-semver-level: minor
```

To revert to legacy keyword-based matching:

```yml
- name: Terraform Module Releaser
  uses: techpivot/terraform-module-releaser@v2
  with:
    semver-mode: keywords
    major-keywords: major change,breaking change
    minor-keywords: feat,feature
    patch-keywords: fix,chore,docs
```

### Understanding the filtering options

- **`module-path-ignore`**: Completely ignores specified module paths. Any module whose path matches any pattern in this
  list will not be processed at all by the action. This is useful for:
  - Excluding example modules (e.g., `**/examples/**`)
  - Skipping test modules (e.g., `**/test/**`)
  - Ignoring documentation-focused modules (e.g., `**/docs/**`)
  - Excluding entire directories or paths that contain Terraform files but shouldn't be versioned as modules

  **Important pattern matching notes:**
  - Patterns are relative to the workspace directory (no leading slash)
  - A pattern like `dir/**` will match files and directories INSIDE `dir` but NOT the `dir` directory itself
  - To match both a directory and its contents, you need both patterns: `dir,dir/**`

  Example:

  ```yaml
  module-path-ignore: "**/examples/**,**/test/**,root-modules"
  ```

- **`module-change-exclude-patterns`**: These patterns determine which file changes are _ignored_ when checking if a
  module needs a new release. For example, changes to documentation, examples, or workflow files typically don't require
  a new module release.

  **Key details:**
  - Patterns are relative to each **module directory**, not the workspace root
  - Uses `matchBase: true` for pattern matching, so `*.md` will match any Markdown file in any subdirectory
  - Applied only after a module is identified but before determining if it needs a version change
  - Default patterns: `.gitignore, *.md, *.tftest.hcl, tests/**`
  - Use this for files that should be part of the module but don't affect its functionality

  **Common use cases:**
  - Documentation files (`*.md`, `docs/**`)
  - Test files (`tests/**`, `*.tftest.hcl`)
  - Examples (`examples/**`)
  - Metadata files (`.gitignore`, `.gitattributes`)

  Example:

  ```yaml
  module-change-exclude-patterns: ".gitignore,*.md,docs/**,examples/**,*.tftest.hcl,tests/**"
  ```

  > **Warning**: Avoid excluding `*.tf` files, as they are essential for module functionality and versioning.

- **`module-asset-exclude-patterns`**: When building a release asset for a module, these patterns determine which files
  are _excluded_ from the asset. This helps reduce the asset size by omitting test files, examples, documentation, etc.

  **Key details:**
  - Patterns are relative to each **module directory**, not the workspace root
  - Uses `matchBase: true` for pattern matching (same as `module-change-exclude-patterns`)
  - Applied during the bundle/archive creation phase for GitHub releases
  - Default patterns: `.gitignore, *.md, *.tftest.hcl, tests/**`
  - These patterns do NOT affect versioning decisions - only the contents of release assets

  **Common use cases:**
  - Test directories and files (`tests/**`, `*.tftest.hcl`)
  - Documentation that's not needed for module functionality (`*.md`)
  - Development-specific files (`.gitignore`, `CHANGELOG.md`)
  - Example code that shouldn't be included in the release (`examples/**`)

  Example:

  ```yaml
  module-asset-exclude-patterns: ".gitignore,*.md,examples/**,tests/**,*.tftest.hcl"
  ```

  > **Important**: Unlike `module-change-exclude-patterns`, these patterns only affect what goes into the release asset,
  > not whether a release is triggered. All pattern matching is implemented using
  > [minimatch](https://github.com/isaacs/minimatch), which supports glob patterns similar to those used in `.gitignore`
  > files. For more details on the pattern matching implementation, see our
  > [source code](https://github.com/techpivot/terraform-module-releaser/blob/main/src/utils/file.ts) or visit the
  > [minimatch documentation](https://github.com/isaacs/minimatch).

  ### Configuring the Wiki Usage Template

The `wiki-usage-template` input allows you to customize the "Usage" section of the generated wiki page for each module.
You can use the following dynamic variables in your template:

<!-- markdownlint-disable MD038 -->

| Variable                        | Description                                                                                          | Example                                                         |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `{{module_name}}`               | The name of the module.                                                                              | `aws/s3-bucket`                                                 |
| `{{latest_tag}}`                | The latest Git tag for the module.                                                                   | `aws/s3-bucket/v1.2.3`                                          |
| `{{latest_tag_version_number}}` | The version number of the latest tag (Always excludes any `v` prefix)                                | `1.2.3`                                                         |
| `{{ref}}`                       | The reference to use in the source URL (tag or commit SHA depending on `module-ref-mode`).           | `aws/s3-bucket/v1.2.3` or `abc123def456` (when mode is `sha`)   |
| `{{ref_comment}}`               | Human-readable tag comment when using SHA mode (empty when using tag mode).                          | ` # v1.2.3` (when mode is `sha`) or empty string                |
| `{{module_source}}`             | The Git source URL for the module with `git::` prefix, respecting the `use-ssh-source-format` input. | `git::ssh://github.com/techpivot/terraform-module-releaser.git` |
| `{{module_name_terraform}}`     | A Terraform-safe version of the module name (e.g., special characters replaced with underscores).    | `aws_s3_bucket`                                                 |

<!-- markdownlint-enable MD038 -->

### Hiding the No-Changes Release Plan Comment

By default, every open pull request run posts a "Release Plan" comment, even when the pull request does not change any
Terraform modules. In repositories where many pull requests never touch a module, this can be noisy for reviewers.

Set `hide-no-changes-pr-comment: true` to suppress this comment when the pull request has **nothing to report**. A pull
request has nothing to report when all of the following are true:

- No Terraform modules need a release.
- No tag/release cleanup is pending (only relevant when `delete-legacy-tags` is enabled).
- The wiki status check did not fail.

When the flag is enabled and the pull request has nothing to report:

- **No comment exists yet** — nothing is posted, so reviewers receive no comment and no email notification.
- **A comment already exists** (for example, an earlier push had module changes that were later removed) — the existing
  comment is updated in place and minimized/collapsed. Because this is an edit to an existing comment rather than a new
  one, GitHub does not send a new email notification, and the comment remains expandable.

When the pull request **does** have changes, the Release Plan comment is posted exactly as before (recreated at the
bottom of the timeline to signal a fresh run). This setting only affects the open-pull-request Release Plan comment; the
post-merge release comment is unaffected.

### Example Usage with Inputs

````yml
name: Terraform Module Releaser
on:
  pull_request:
    types: [opened, reopened, synchronize, closed] # Closed required
    branches:
      - main

permissions:
  contents: write # Required for to push tags, create release, and push changes to the wiki
  pull-requests: write # Required to comment on pull request

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout code
        uses: actions/checkout@v4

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

The following outputs are available from this action:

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
  "changed-module-paths": ["/home/runner/work/terraform-module-releaser/terraform-module-releaser/aws/vpc"],
  "changed-modules-map": {
    "aws/vpc": {
      "path": "modules/aws/vpc",
      "latestTag": "aws/vpc/v1.0.0",
      "releaseTag": "aws/vpc/v1.1.0",
      "releaseType": "minor",
      "action": "created"
    }
  },
  "all-module-names": ["aws/s3", "aws/vpc"],
  "all-module-paths": [
    "/home/runner/work/terraform-module-releaser/terraform-module-releaser/aws/s3",
    "/home/runner/work/terraform-module-releaser/terraform-module-releaser/aws/vpc"
  ],
  "all-modules-map": {
    "aws/s3": {
      "path": "modules/aws/s3",
      "latestTag": "aws/s3/v2.1.0",
      "latestTagVersion": "v2.1.0"
    },
    "aws/vpc": {
      "path": "modules/aws/vpc",
      "latestTag": "aws/vpc/v1.0.0",
      "latestTagVersion": "v1.0.0"
    }
  }
}
```

> **Note**: When using outputs during the `closed` event, the `changed-modules-map` output will show `latestTag` as the
> previous release version, while `releaseTag` reflects the tag that this pull request's release actually resolved to.
> To reference the newly published version, use the value of `releaseTag`.

#### The `action` field (`closed` event only)

Releases are idempotent and self-healing, so a merge re-run does not always create a new version — it may find the
module already released, or recover a release onto an existing tag. Each `changed-modules-map` entry therefore carries
an `action` field on the `closed` event, and `releaseTag` always names a tag that **actually exists**:

| `action`    | Meaning                                                                       | `releaseTag`     |
| ----------- | ----------------------------------------------------------------------------- | ---------------- |
| `created`   | A new version was bumped, tagged, and released.                               | the new tag      |
| `recovered` | A missing release was created for a tag this pull request had already pushed. | the existing tag |
| `skipped`   | This pull request had already released this module; nothing was created.      | the existing tag |
| `none`      | Nothing was released for this module on this run.                             | `null`           |

Branch on `action` before treating `releaseTag` as a newly published release — for example, to avoid re-publishing to a
registry on a workflow re-run:

```yaml
- name: Publish newly released modules
  run: |
    echo '${{ steps.release.outputs.changed-modules-map }}' \
      | jq -r 'to_entries[] | select(.value.action == "created") | .value.releaseTag'
```

> The `action` field is only present on the `closed` (merge) event. On `opened`/`synchronize` runs, `releaseTag` remains
> the version that _would_ be created.

## Terraform Docs Configuration

This action supports custom **terraform-docs** configuration for wiki documentation generation. When generating docs for
a module, it searches for a `.terraform-docs.yml` file in the following order:

1. The module directory
2. The `.config/` subdirectory of the module directory
3. Parent directories (repeating steps 1–2 at each level)
4. The workspace root directory and its `.config/` subdirectory

The first config file found wins — closest to the module takes precedence. If found, user settings are preserved (e.g.,
`content`, `sections`, `settings`). However, `formatter` is always set to `markdown table` and `output.file` and
`output.mode` are always overridden to ensure consistent output routing for the wiki. Other `output` keys (such as
`template`) are preserved from your config. If no config file is found, sensible defaults are used.

## Parsing Behavior

- This action uses [Conventional Commits](https://www.conventionalcommits.org/) by default to automatically determine
  the release type _(major, minor, or patch)_ based on commit messages. This behavior is configurable via
  [inputs](#input-parameters). For legacy keyword-based matching, set `semver-mode: keywords`.
- Versioning is done using [Semantic Versioning (SemVer)](https://semver.org/), which provides a clear and consistent
  way to manage module versions.
- Commit messages are linked to the respective Terraform directories _(handling PRs that may have separate modules and
  changed files)_. When `analyze-pr-title` is enabled, the pull request title is the one exception: it applies to every
  module the pull request changes.
- Unlike the original inspiration, which relied on labels for tagging and versioning, this action leverages commit
  messages to determine the release type. This approach simplifies the process and eliminates the complexity introduced
  by labels, which were PR-specific and didn't account for individual commits per module. By using commit messages, we
  can now accurately tag and version only the relevant commits, providing a more precise and efficient release
  management process.

## Notes

- **100% GitHub-based**: This action has no external service dependencies, eliminating the need for additional
  authentication and complexity. Unlike earlier variations that stored built module assets in external services like
  Amazon S3, this action keeps everything within GitHub, providing a self-contained and streamlined solution for
  managing Terraform modules. Works seamlessly with both GitHub.com and GitHub Enterprise Server environments.
- **Pull Request-based workflow**: This action runs on the pull_request event, using pull request comments to track
  permanent releases tied to commits. This method ensures persistence, unlike Action Artifacts, which expire. As a
  result, the module does not support non-PR workflows, such as direct pushes to the default branch.

## License

The scripts and documentation in this project are released under the [MIT License](./LICENSE.md).

## Security

For detailed information about security practices and guidelines, check out the [Security Documentation](./security.md).
