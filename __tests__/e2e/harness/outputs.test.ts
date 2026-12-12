import { OUTPUTS_MARKER, parseErrors, parseOutputs } from '@/tests/e2e/harness/outputs';
import { describe, expect, it } from 'vitest';

const TIMESTAMP = '2026-12-11T23:42:25.1234567Z';

/** A job log with the given lines, the way GitHub serves it. */
const jobLog = (...lines: string[]) => lines.map((line) => `${TIMESTAMP} ${line}\r\n`).join('');

describe('e2e/harness/outputs', () => {
  describe('parseOutputs()', () => {
    it('should parse the JSON of every output', () => {
      const outputs = {
        'changed-module-names': '["modules/kms"]',
        'changed-modules-map': '{"modules/kms":{"latestTag":null}}',
      };

      expect(parseOutputs(jobLog('before', `${OUTPUTS_MARKER}${JSON.stringify(outputs)}`, 'after'))).toEqual({
        'changed-module-names': ['modules/kms'],
        'changed-modules-map': { 'modules/kms': { latestTag: null } },
      });
    });

    it('should skip the lines that show the command', () => {
      const log = jobLog(
        `##[group]Run echo "${OUTPUTS_MARKER}command"`,
        `\u001b[36;1mecho "${OUTPUTS_MARKER}command"\u001b[0m`,
        `${OUTPUTS_MARKER}{"all-module-names":"[]"}`,
      );

      expect(parseOutputs(log)).toEqual({ 'all-module-names': [] });
    });

    it('should throw when the log does not hold the outputs', () => {
      expect(() => parseOutputs(jobLog('nothing here'))).toThrow(`No line with ${OUTPUTS_MARKER}`);
    });

    it('should throw when an output is not JSON', () => {
      expect(() => parseOutputs(jobLog(`${OUTPUTS_MARKER}{"all-module-names":"kms"}`))).toThrow(SyntaxError);
    });
  });

  describe('parseErrors()', () => {
    it('should return the first line of each error', () => {
      const log = [
        '2026-12-12T03:06:25.8758284Z ##[endgroup]',
        '2026-12-12T03:06:25.8783452Z ##[error]Failed to create a comment',
        '',
        'permissions:',
        '2026-12-12T03:06:26.0000000Z echo "##[error]not an error"',
        '2026-12-12T03:06:26.0000000Z ##[error]Process completed with exit code 1.',
      ].join('\n');

      expect(parseErrors(log)).toEqual(['Failed to create a comment', 'Process completed with exit code 1.']);
      expect(parseErrors('2026-12-12T03:06:25.8758284Z All good')).toEqual([]);
    });
  });
});
