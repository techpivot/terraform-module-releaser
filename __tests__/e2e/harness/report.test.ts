import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type FailureReport, publishReport, renderFailureReport, renderJobLog } from '@/tests/e2e/harness/report';
import { afterEach, beforeEach, describe, expect, it, type TestError, vi } from 'vitest';

/** A report of a scenario that waited for two runs, of which the second failed. */
const createReport = (overrides: Partial<FailureReport> = {}): FailureReport => ({
  name: 'first release > releases each module',
  repository: 'e2e-first-release-abc',
  errors: [{ message: 'The run for closed #1 ended with failure, not success' }],
  runs: [
    { label: 'opened #1', conclusion: 'success', seconds: 12 },
    { label: 'closed #1', conclusion: 'failure', seconds: 20 },
  ],
  state: {
    tags: ['modules/kms/v1.0.0'],
    releases: [],
    comments: { 1: ['## Release plan', '## Released'] },
  },
  lastLog: { label: 'closed #1', log: '2026-12-12T17:00:00.1234567Z ##[error]Something broke\n' },
  ...overrides,
});

describe('e2e/harness/report', () => {
  describe('renderFailureReport()', () => {
    it('should show the error, the runs, what the repository holds, and the last job log', () => {
      const markdown = renderFailureReport(createReport());

      expect(markdown).toContain('### ❌ first release > releases each module');
      expect(markdown).toContain('```text\nThe run for closed #1 ended with failure, not success\n```');
      expect(markdown).toContain('| opened #1 | success | 12s |\n| closed #1 | failure | 20s |');
      expect(markdown).toContain('**Repository:** `e2e-first-release-abc`');
      expect(markdown).toContain('**Tags:** `modules/kms/v1.0.0`');
      expect(markdown).toContain('**Releases:** none');
      expect(markdown).toContain('<summary>Comment 1 of 2 on #1</summary>\n\n## Release plan\n');
      expect(markdown).toContain('<summary>Comment 2 of 2 on #1</summary>\n\n## Released\n');
      expect(markdown).toContain('<summary>Job log: closed #1</summary>\n\n```text\n##[error]Something broke\n```');
    });

    it('should show the difference a check found and the errors behind an error, without terminal colors', () => {
      const markdown = renderFailureReport(
        createReport({
          errors: [
            {
              message: 'expected [ \u001b[32m1\u001b[39m ] to deeply equal [ 2 ]',
              diff: '- Expected\n+ Received\n\n- 2\n+ 1',
              cause: { message: 'Could not set up', cause: { message: 'Bad credentials' } },
            },
          ],
        }),
      );

      expect(markdown).toContain(
        '```text\nexpected [ 1 ] to deeply equal [ 2 ]\n\n- Expected\n+ Received\n\n- 2\n+ 1\n\n' +
          'Caused by: Could not set up\n\nCaused by: Bad credentials\n```',
      );
    });

    it('should stop at a cause that is not an error, or that it has shown already', () => {
      const looping: TestError = { message: 'Outer', cause: { message: 'Inner' } };
      (looping.cause as TestError).cause = looping;

      expect(renderFailureReport(createReport({ errors: [looping] }))).toContain(
        '```text\nOuter\n\nCaused by: Inner\n```',
      );
      expect(
        renderFailureReport(createReport({ errors: [{ message: 'Outer', cause: null as unknown as TestError }] })),
      ).toContain('```text\nOuter\n```');
    });

    it('should fence an error so that backticks in it cannot end the block', () => {
      const markdown = renderFailureReport(createReport({ errors: [{ message: 'expected ```hcl to be gone' }] }));

      expect(markdown).toContain('````text\nexpected ```hcl to be gone\n````');
    });

    it('should say what it could not read, and leave out what there is not', () => {
      const markdown = renderFailureReport(
        createReport({
          runs: [],
          state: { tags: new Error('Not Found'), releases: new Error('Not Found'), comments: new Error('Bad gateway') },
          lastLog: undefined,
        }),
      );

      expect(markdown).toContain('No workflow run completed.');
      expect(markdown).toContain('**Tags:** could not be read (Not Found)');
      expect(markdown).toContain('**Releases:** could not be read (Not Found)');
      expect(markdown).toContain('**Comments:** could not be read (Bad gateway)');
      expect(markdown).not.toContain('Job log');
    });
  });

  describe('renderJobLog()', () => {
    it('should drop the timestamps', () => {
      expect(renderJobLog('2026-12-12T17:00:00.1234567Z first\n2026-12-12T17:00:01.0000000Z second\n')).toBe(
        'first\nsecond',
      );
    });

    it('should keep the end of a long log', () => {
      const log = Array.from({ length: 250 }, (_, index) => `2026-12-12T17:00:00.0000000Z line ${index + 1}`).join(
        '\n',
      );

      const lines = renderJobLog(log).split('\n');

      expect(lines).toHaveLength(201);
      expect(lines[0]).toBe('[50 earlier lines left out]');
      expect(lines[1]).toBe('line 51');
      expect(lines.at(-1)).toBe('line 250');
    });
  });

  describe('publishReport()', () => {
    let dir: string;
    let summary: string;

    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'tmr-report-test-'));
      summary = join(dir, 'summary.md');
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(async () => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      await rm(dir, { recursive: true, force: true });
    });

    it('should add the report to the job summary', async () => {
      vi.stubEnv('GITHUB_STEP_SUMMARY', summary);
      await writeFile(summary, 'Before\n');

      await publishReport('### ❌ report');

      expect(await readFile(summary, 'utf8')).toBe('Before\n### ❌ report\n');
      expect(console.error).not.toHaveBeenCalled();
    });

    it('should print the report outside GitHub Actions', async () => {
      vi.stubEnv('GITHUB_STEP_SUMMARY', '');

      await publishReport('### ❌ report');

      expect(console.error).toHaveBeenCalledExactlyOnceWith('### ❌ report');
    });

    it('should print the report, and say where it is, once the job summary is nearly full', async () => {
      vi.stubEnv('GITHUB_STEP_SUMMARY', summary);
      await writeFile(summary, 'x'.repeat(768 * 1024));

      await publishReport('### ❌ report');

      expect(console.error).toHaveBeenCalledExactlyOnceWith('### ❌ report');
      expect((await readFile(summary, 'utf8')).endsWith('the job summary is full.\n\n')).toBe(true);
    });
  });
});
