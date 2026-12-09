import type { RELEASE_REASON, RELEASE_TYPE, RELEASE_TYPE_SOURCE, SEMVER_MODE } from '@/utils/constants';

/**
 * Common types used across the application
 */

/**
 * Represents the semantic release type associated with a release.
 *
 * This type is derived from the `RELEASE_TYPE` constant object,
 * ensuring that only valid predefined release reasons can be used.
 *
 * @see {@link RELEASE_TYPE} for the available release reason values
 */
export type ReleaseType = (typeof RELEASE_TYPE)[keyof typeof RELEASE_TYPE];

/**
 * Represents a reason for triggering a release.
 *
 * This type is derived from the `RELEASE_REASON` constant object,
 * ensuring that only valid predefined release reasons can be used.
 *
 * @see {@link RELEASE_REASON} for the available release reason values
 */
export type ReleaseReason = (typeof RELEASE_REASON)[keyof typeof RELEASE_REASON];

/**
 * Represents what decided a module's release type: its commits, the pull request title, or the
 * default level.
 *
 * This type is derived from the `RELEASE_TYPE_SOURCE` constant object,
 * ensuring that only valid predefined sources can be used.
 *
 * @see {@link RELEASE_TYPE_SOURCE} for the available source values
 */
export type ReleaseTypeSource = (typeof RELEASE_TYPE_SOURCE)[keyof typeof RELEASE_TYPE_SOURCE];

/**
 * Represents the semver mode used to determine version bumps.
 *
 * - `'keywords'`: Uses simple keyword substring matching (existing behavior)
 * - `'conventional-commits'`: Uses Conventional Commits specification parsing
 *
 * @see {@link SEMVER_MODE} for the available mode values
 */
export type SemverMode = (typeof SEMVER_MODE)[keyof typeof SEMVER_MODE];
