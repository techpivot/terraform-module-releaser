import { hasMarkerLine, parseReleaseComment, parseReleasePlan } from '@/tests/e2e/harness/comments';
import { PR_RELEASE_COMMENT_MARKER, PR_SUMMARY_MARKER } from '@/utils/constants';
import { describe, expect, it } from 'vitest';

// Shaped like the comments that src/pull-request.ts renders
const RELEASE_PLAN = [
  PR_SUMMARY_MARKER,
  '\n# 📋 Release Plan\n',
  '| Module | Type | Latest<br>Version | New<br>Version | Release<br>Details |',
  '|--|--|--|--|--|',
  '| <nobr><code>modules/kms</code></nobr> | minor | v1.0.0 | **v1.1.0**<sup>1</sup> | 📝 Changed Files |',
  '| <nobr><code>modules/vpc-endpoint</code></nobr> | patch |  | **v1.0.0** | 🆕 Initial Release<br>📝 Changed Files |',
  '',
  '<sup>1</sup> The pull request title set the release type.',
  '\n# 📝 Changelog\n',
  '## `modules/kms/v1.1.0`',
].join('\n');

const RELEASE_COMMENT = [
  PR_RELEASE_COMMENT_MARKER,
  '\n## :rocket: Terraform Module Releases\n',
  'The following Terraform modules have been released:\n',
  '- **`modules/kms/v1.1.0`** • [Release Notes](https://github.com/owner/repo/releases/tag/modules/kms/v1.1.0)',
  '- **`modules/vpc-endpoint/v1.0.0`** • [Release Notes](https://github.com/owner/repo/releases/tag/modules/vpc-endpoint/v1.0.0)',
].join('\n');

describe('e2e/harness/comments', () => {
  describe('hasMarkerLine()', () => {
    it.each([
      { name: 'on the first line', body: `${PR_SUMMARY_MARKER}\nbody`, expected: true },
      {
        name: 'on a line of its own, with CRLF and spaces',
        body: `text\r\n  ${PR_SUMMARY_MARKER} \r\nbody`,
        expected: true,
      },
      { name: 'quoted in a reply', body: `> ${PR_SUMMARY_MARKER}\nreply`, expected: false },
      { name: 'inside a sentence', body: `see ${PR_SUMMARY_MARKER} here`, expected: false },
    ])('should find the marker $name: $expected', ({ body, expected }) => {
      expect(hasMarkerLine(body, PR_SUMMARY_MARKER)).toBe(expected);
    });
  });

  describe('parseReleasePlan()', () => {
    it('should parse every row, without footnote marks', () => {
      expect(parseReleasePlan(RELEASE_PLAN)).toEqual([
        {
          module: 'modules/kms',
          type: 'minor',
          latestVersion: 'v1.0.0',
          newVersion: 'v1.1.0',
          reasons: ['📝 Changed Files'],
        },
        {
          module: 'modules/vpc-endpoint',
          type: 'patch',
          latestVersion: '',
          newVersion: 'v1.0.0',
          reasons: ['🆕 Initial Release', '📝 Changed Files'],
        },
      ]);
    });

    it('should return no rows when no module changed', () => {
      const body = [PR_SUMMARY_MARKER, '\n# 📋 Release Plan\n', 'No terraform modules updated in this pull request.'];

      expect(parseReleasePlan(body.join('\n'))).toEqual([]);
    });

    it.each([
      {
        name: 'a comment without the marker',
        body: RELEASE_PLAN.replace(PR_SUMMARY_MARKER, ''),
        error: 'Not a release plan',
      },
      {
        name: 'a row with a missing cell',
        body: `${PR_SUMMARY_MARKER}\n| <nobr><code>modules/kms</code></nobr> | patch | **v1.0.1** |`,
        error: 'Expected 5 cells',
      },
    ])('should fail on $name', ({ body, error }) => {
      expect(() => parseReleasePlan(body)).toThrow(error);
    });
  });

  describe('parseReleaseComment()', () => {
    it('should list the release titles', () => {
      expect(parseReleaseComment(RELEASE_COMMENT)).toEqual(['modules/kms/v1.1.0', 'modules/vpc-endpoint/v1.0.0']);
    });

    it('should fail on a comment without the marker', () => {
      expect(() => parseReleaseComment(RELEASE_PLAN)).toThrow('Not a post-release comment');
    });
  });
});
