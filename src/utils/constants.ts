/**
 * Defines valid separator characters for tag directory paths in Terraform module releases.
 *
 * When finding a Terraform module like `modules/aws/s3-bucket`, the release tag would typically be
 * `modules/aws/s3-bucket/v1.0.0`. This constant allows for alternative separators in the tag path.
 *
 * For example, with these separators, the following tag formats would all be valid:
 * - `modules/aws/s3-bucket/v1.0.0` (using '/')
 * - `modules-aws-s3-bucket-v1.0.0` (using '-')
 * - `modules_aws_s3_bucket_v1.0.0` (using '_')
 * - `modules.aws.s3.bucket.v1.0.0` (using '.')
 *
 * The default separator is '/' as defined in action.yml.
 */
export const VALID_TAG_DIRECTORY_SEPARATORS = ['-', '_', '/', '.'];

/**
 * Regular expression that matches version tags in the format of semantic versioning.
 * This regex validates version strings like "1.2.3" or "v1.2.3" and includes capture groups.
 * Group 1: Major version number
 * Group 2: Minor version number
 * Group 3: Patch version number
 *
 * It allows either a numerical portion (e.g., "1.2.3") or one prefixed with 'v' (e.g., "v1.2.3"),
 * which is the proper semver default format.
 */
export const VERSION_TAG_REGEX = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/**
 * Matches a Terraform module tag in the format: module-name/v1.2.3 or module-name/1.2.3
 * Group 1: module name, Group 2: version (with or without 'v' prefix)
 */
/**
 * Regular expression pattern to match a module tag in the format: prefix + separator + version
 * Where:
 * - Group 1: prefix (e.g., "module", "feature")
 * - Group 2: separator (one of: '-', '_', '/', '.')
 * - Group 3: Complete version string with optional 'v' prefix (e.g., "v1.0.0", "1.0.0")
 * - Group 4: Major version number
 * - Group 5: Minor version number
 * - Group 6: Patch version number
 *
 * Example matches:
 * - "module-v1.0.0" → ["module-v1.0.0", "module", "-", "v1.0.0", "1", "0", "0"]
 * - "feature_2.3.4" → ["feature_2.3.4", "feature", "_", "2.3.4", "2", "3", "4"]
 * - "service/v0.1.0" → ["service/v0.1.0", "service", "/", "v0.1.0", "0", "1", "0"]
 *
 * Note: In the character class [-_/.], only the dot (.) requires escaping to match literal periods.
 * The hyphen (-) doesn't need escaping when at the start/end of the character class.
 * The forward slash (/) doesn't need escaping in JavaScript regex character classes.
 */
export const MODULE_TAG_REGEX = /^(.+)([-_/.])(v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*))$/;

/**
 * Release type constants for semantic versioning
 */
export const RELEASE_TYPE = {
  MAJOR: 'major',
  MINOR: 'minor',
  PATCH: 'patch',
} as const;

/**
 * Valid semantic version levels for default-semver-level configuration
 */
export const VALID_SEMVER_LEVELS = [RELEASE_TYPE.PATCH, RELEASE_TYPE.MINOR, RELEASE_TYPE.MAJOR] as const;

/**
 * Release reason constants - why a module needs a release
 */
export const RELEASE_REASON = {
  INITIAL: 'initial',
  DIRECT_CHANGES: 'direct-changes',
  LOCAL_DEPENDENCY_UPDATE: 'local-dependency-update',
} as const;

/**
 * Release type source constants - what decided a module's release type
 */
export const RELEASE_TYPE_SOURCE = {
  /** A commit matches the release type, and the pull request title, if analyzed, matches nothing higher */
  COMMITS: 'commits',
  /** The pull request title matches a higher release type than any commit (`analyze-pr-title`) */
  PR_TITLE: 'pr-title',
  /** Nothing matches a rule of the active mode, so the default level applies */
  DEFAULT_LEVEL: 'default-level',
} as const;

/**
 * Wiki status constants - status of wiki operations
 */
export const WIKI_STATUS = {
  SUCCESS: 'SUCCESS',
  FAILURE_CHECKOUT: 'FAILURE_CHECKOUT',
  FAILURE_TERRAFORM_DOCS_INSTALL: 'FAILURE_TERRAFORM_DOCS_INSTALL',
  FAILURE_TERRAFORM_DOCS_RUN: 'FAILURE_TERRAFORM_DOCS_RUN',
  DISABLED: 'DISABLED',
} as const;
export const WIKI_HOME_FILENAME = 'Home.md';
export const WIKI_SIDEBAR_FILENAME = '_Sidebar.md';
export const WIKI_FOOTER_FILENAME = '_Footer.md';

export const GITHUB_ACTIONS_BOT_NAME = 'GitHub Actions';
export const GITHUB_ACTIONS_BOT_USERNAME = 'github-actions[bot]';

export const PR_SUMMARY_MARKER = '<!-- techpivot/terraform-module-releaser — pr-summary-marker -->';

/**
 * Current post-release comment identity marker (written and read by this version of the action). The
 * schema digit makes future changes detectable, and it is intentionally distinct from
 * {@link LEGACY_PR_RELEASE_COMMENT_MARKER} so new and legacy post-release comments are trivially distinguishable.
 */
export const PR_RELEASE_COMMENT_MARKER = '<!-- techpivot/terraform-module-releaser:release:1 -->';

/**
 * The previous (pre-marker-scheme) post-release comment marker. READ-ONLY: never written by current
 * code. The legacy gate in `createTaggedReleases` uses it to recognize pull requests that completed
 * their release under an older version of the action, preserving the old "don't double-release"
 * behavior without parsing editable release-note text.
 */
export const LEGACY_PR_RELEASE_COMMENT_MARKER = '<!-- techpivot/terraform-module-releaser — release-marker -->';

/**
 * Hidden, schema-versioned marker embedded in each release BODY this action creates, tying the release
 * to the pull request that produced it. This is the durable idempotency key for self-healing releases:
 * `createTaggedReleases` scans release bodies for it (version-agnostically) to decide what to (re)create.
 * See `buildPrMarker` / `matchesPrMarker` in `src/utils/markers.ts`.
 */
export const RELEASE_BODY_PR_MARKER_PREFIX = '<!-- techpivot/terraform-module-releaser:release-pr:';
export const RELEASE_BODY_PR_MARKER_SCHEMA = 1;

export const PROJECT_URL = 'https://github.com/techpivot/terraform-module-releaser';

export const BRANDING_COMMENT = `<h4 align="center"><sub align="middle">Powered by:&nbsp;&nbsp;<a href="${PROJECT_URL}"><img src="https://raw.githubusercontent.com/techpivot/terraform-module-releaser/refs/heads/main/assets/octicons-mark-github.svg" height="12" width="12" align="center" /></a> <a href="${PROJECT_URL}">techpivot/terraform-module-releaser</a></sub></h4>`;
export const BRANDING_WIKI = `<h3 align="center">Powered by:&nbsp;&nbsp;<a href="${PROJECT_URL}"><img src="https://raw.githubusercontent.com/techpivot/terraform-module-releaser/refs/heads/main/assets/octicons-mark-github.svg" height="14" width="14" align="center" /></a> <a href="${PROJECT_URL}">techpivot/terraform-module-releaser</a></h3>`;

/**
 * WIKI_TITLE_REPLACEMENTS - This object maps specific characters in wiki titles to visually
 * similar Unicode alternatives to handle GitHub Wiki limitations related to directory structure,
 * uniqueness, and consistent character visibility.
 *
 * ### GitHub Wiki Issues Addressed:
 *
 * - **Slash (`/`) Handling**:
 *   GitHub Wiki does not interpret forward slashes (`/`) as part of a directory structure in titles.
 *   When a title includes a slash, GitHub Wiki only recognizes the last segment (basename) for
 *   navigation, leading to potential conflicts if multiple pages share the same basename but
 *   reside in different contexts. By replacing `/` with a visually similar division slash (`∕`),
 *   this mapping helps preserve the intended path within the title, avoiding structure-related conflicts.
 *
 * - **Hyphen (`-`) Behavior**:
 *   If GitHub encounters a hyphen (`-`) in a title, it will automatically replace it with a figure dash (`‒`).
 *   Additionally, GitHub may move the file to the root directory, overriding any intended subdirectory placement.
 *   This behavior can lead to confusion and disorganization within the wiki. To maintain consistent naming
 *   conventions and avoid unintended movements of files, the hyphen is replaced with a figure dash in titles
 *   to ensure proper display and organization.
 *
 * ### Key-Value Pairs:
 * - Each **key** represents an original character in the title that may be problematic in GitHub Wiki.
 * - Each **value** is a Unicode replacement character chosen to visually resemble the original while
 *   avoiding structural or display conflicts.
 *
 * ### Current Mappings:
 * - `'/'` → `'∕'` (U+2215 Division Slash): Replaces forward slashes in titles to prevent directory
 *   conflicts.
 * - `'-'` → `'‒'` (U+2012 Figure Dash): Replaces hyphen with figure dash for better display and to avoid
 *   GitHub's auto-movement to the root directory.
 */
export const WIKI_TITLE_REPLACEMENTS: { [key: string]: string } = {
  '/': '∕', // Replace forward slash with a visually similar division slash (U+2215)
  '-': '‒', // Replace hyphen with figure dash (U+2012) for better display and to avoid GitHub's auto-movement
};

/**
 * Module reference mode constants - controls how module examples reference versions
 */
export const MODULE_REF_MODE_TAG = 'tag' as const;
export const MODULE_REF_MODE_SHA = 'sha' as const;
export const VALID_MODULE_REF_MODES = [MODULE_REF_MODE_TAG, MODULE_REF_MODE_SHA] as const;

/**
 * Semver mode constants — controls how version bumps are determined from commit messages.
 *
 * - `KEYWORDS`: Simple keyword substring matching against commit messages (existing behavior)
 * - `CONVENTIONAL_COMMITS`: Structured parsing per the Conventional Commits specification
 */
export const SEMVER_MODE = {
  KEYWORDS: 'keywords',
  CONVENTIONAL_COMMITS: 'conventional-commits',
} as const;

/**
 * Valid semver mode values for the `semver-mode` input.
 */
export const VALID_SEMVER_MODES = [SEMVER_MODE.KEYWORDS, SEMVER_MODE.CONVENTIONAL_COMMITS] as const;

/**
 * The terraform-docs configuration filename supported by this action.
 *
 * We intentionally align with the current terraform-docs-supported `.terraform-docs.yml`
 * filename and use it for module-level discovery.
 */
export const TERRAFORM_DOCS_CONFIG_FILENAME = '.terraform-docs.yml';
