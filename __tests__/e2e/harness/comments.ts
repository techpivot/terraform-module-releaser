import { PR_RELEASE_COMMENT_MARKER, PR_SUMMARY_MARKER } from '@/utils/constants';

/** A row of the release plan that the action comments on a pull request. */
export interface ReleasePlanEntry {
  module: string;
  type: string;
  /** Empty for a module that has never been released. */
  latestVersion: string;
  newVersion: string;
  reasons: string[];
}

/**
 * Whether `marker` occupies a line of its own in `body`, the way the action writes its markers.
 *
 * @param body - A comment body
 * @param marker - One of the action's comment markers
 * @returns Whether the comment carries the marker
 */
export function hasMarkerLine(body: string, marker: string): boolean {
  return body.split('\n').some((line) => line.trim() === marker);
}

/**
 * Returns the text between the first `start` in `text` and the next `end`.
 *
 * @param text - The text to search
 * @param start - What comes before the text to return
 * @param end - What comes after it
 * @returns The text in between
 * @throws {Error} When `text` does not hold `start` followed by `end`
 */
function between(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  const to = from === -1 ? -1 : text.indexOf(end, from + start.length);
  if (to === -1) {
    throw new Error(`Expected ${start}…${end} in: ${text}`);
  }

  return text.slice(from + start.length, to);
}

/** How each row of the release plan table starts (see addReleasePlanComment() in src/pull-request.ts). */
const PLAN_ROW_PREFIX = '| <nobr><code>';

/**
 * Parses the release plan table of the action's pull request comment.
 *
 * A row looks like `| <nobr><code>modules/kms</code></nobr> | patch | v1.0.0 | **v1.0.1**<sup>1</sup> | 📝 Changed Files |`.
 * Footnote marks are dropped from the new version.
 *
 * @param body - Body of the release plan comment
 * @returns The rows, in table order; none when the plan says no module changed
 * @throws {Error} When the body is not a release plan comment, or a row has an unexpected shape
 */
export function parseReleasePlan(body: string): ReleasePlanEntry[] {
  if (!hasMarkerLine(body, PR_SUMMARY_MARKER)) {
    throw new Error(`Not a release plan comment: ${body}`);
  }

  return body
    .split('\n')
    .filter((line) => line.startsWith(PLAN_ROW_PREFIX))
    .map((line) => {
      const cells = line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim());
      if (cells.length !== 5) {
        throw new Error(`Expected 5 cells in release plan row: ${line}`);
      }

      const [name, type, latestVersion, newVersion, reasons] = cells;
      return {
        module: between(name, '<code>', '</code>'),
        type,
        latestVersion,
        newVersion: between(newVersion, '**', '**'),
        reasons: reasons === '' ? [] : reasons.split('<br>'),
      };
    });
}

/** How each line of the post-release comment that names a release starts (see src/pull-request.ts). */
const RELEASE_LINE_PREFIX = '- **`';

/**
 * Parses the post-release comment that the action adds to a merged pull request.
 *
 * Each release is a line like ``- **`modules/kms/v1.0.0`** • [Release Notes](…)``.
 *
 * @param body - Body of the post-release comment
 * @returns The titles of the releases, in comment order
 * @throws {Error} When the body is not a post-release comment
 */
export function parseReleaseComment(body: string): string[] {
  if (!hasMarkerLine(body, PR_RELEASE_COMMENT_MARKER)) {
    throw new Error(`Not a post-release comment: ${body}`);
  }

  return body
    .split('\n')
    .filter((line) => line.startsWith(RELEASE_LINE_PREFIX))
    .map((line) => between(line, RELEASE_LINE_PREFIX, '`**'));
}
