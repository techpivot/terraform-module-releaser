import { appendFile, stat } from 'node:fs/promises';
import { stripVTControlCharacters } from 'node:util';
import type { TestError } from 'vitest';

/** The most lines of an error, a comment, or a job log that a report shows. A log keeps its end, where it fails. */
const MAX_LINES = 200;

/** GitHub drops a job summary of over 1 MiB, Vitest's own report with it, so the reports stop well short of that. */
const SUMMARY_BUDGET_BYTES = 768 * 1024;

/** A workflow run that a scenario waited for. */
export interface RunRecord {
  /** The event that started it, such as `closed #1`. */
  label: string;
  conclusion: string;
  seconds: number;
}

/** What a scenario's repository held when the scenario failed, read just before the repository was deleted. */
export interface RepositoryState {
  tags: string[] | Error;
  releases: string[] | Error;
  /** The comments on each pull request of the scenario, by pull request number. */
  comments: Record<number, string[]> | Error;
}

/** Everything a person needs to understand a failed scenario without its repository, which is gone by then. */
export interface FailureReport {
  /** The scenario's full name. */
  name: string;
  /** Name of the scenario's repository. */
  repository: string;
  errors: readonly TestError[];
  /** The workflow runs the scenario waited for, oldest first. */
  runs: readonly RunRecord[];
  state: RepositoryState;
  /** The job log of the latest of those runs that GitHub served. */
  lastLog?: { label: string; log: string };
}

/**
 * Wraps text in a code block whose fence is longer than any run of backticks in the text, so that none can close it.
 *
 * @param text - The text
 * @returns The Markdown code block
 */
function renderCodeBlock(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));

  return `${fence}text\n${text}\n${fence}`;
}

/**
 * Keeps the last lines of a text.
 *
 * @param text - The text
 * @returns The text, with a note in front when lines were left out
 */
function renderLastLines(text: string): string {
  const lines = text.trimEnd().split('\n');
  if (lines.length <= MAX_LINES) {
    return lines.join('\n');
  }

  return [`[${lines.length - MAX_LINES} earlier lines left out]`, ...lines.slice(-MAX_LINES)].join('\n');
}

/**
 * Turns a job log into what a person reads on GitHub: without the timestamp in front of every line.
 *
 * @param log - The job log
 * @returns The log, shortened to its end
 */
export function renderJobLog(log: string): string {
  return renderLastLines(
    log
      .split('\n')
      .map((line) => line.replace(/^\S+Z /, ''))
      .join('\n'),
  );
}

/**
 * Renders an error with the errors that caused it, and the difference between what a check expected and what it got.
 *
 * @param error - The error
 * @returns The text
 */
function renderError(error: TestError): string {
  const parts = [error.message];
  if (error.diff !== undefined && error.diff !== '') {
    parts.push(error.diff);
  }
  // A cause can be anything, and causes can form a loop
  const seen = new Set<TestError>([error]);
  for (let cause = error.cause; cause instanceof Object && !seen.has(cause); cause = cause.cause) {
    seen.add(cause);
    parts.push(`Caused by: ${cause.message}`);
  }

  return renderLastLines(stripVTControlCharacters(parts.join('\n\n')));
}

/**
 * Renders a list of names, or why it could not be read.
 *
 * @param value - The names
 * @returns Markdown
 */
function renderNames(value: string[] | Error): string {
  if (value instanceof Error) {
    return `could not be read (${value.message})`;
  }

  return value.length === 0 ? 'none' : value.map((name) => `\`${name}\``).join(', ');
}

/**
 * Renders the report of a failed scenario as Markdown, for the job summary.
 *
 * @param report - The failed scenario
 * @returns Markdown
 */
export function renderFailureReport({ name, repository, errors, runs, state, lastLog }: FailureReport): string {
  const lines = [`### ❌ ${name}`, '', ...errors.flatMap((error) => [renderCodeBlock(renderError(error)), ''])];

  if (runs.length === 0) {
    lines.push('No workflow run completed.', '');
  } else {
    lines.push(
      '| Workflow run | Result | Time |',
      '| --- | --- | --- |',
      ...runs.map(({ label, conclusion, seconds }) => `| ${label} | ${conclusion} | ${seconds}s |`),
      '',
    );
  }

  lines.push(
    `**Repository:** \`${repository}\``,
    '',
    `**Tags:** ${renderNames(state.tags)}`,
    '',
    `**Releases:** ${renderNames(state.releases)}`,
    '',
  );

  if (state.comments instanceof Error) {
    lines.push(`**Comments:** could not be read (${state.comments.message})`, '');
  } else {
    for (const [number, bodies] of Object.entries(state.comments)) {
      for (const [index, body] of bodies.entries()) {
        lines.push(
          `<details><summary>Comment ${index + 1} of ${bodies.length} on #${number}</summary>`,
          '',
          renderLastLines(body),
          '',
          '</details>',
          '',
        );
      }
    }
  }

  if (lastLog !== undefined) {
    lines.push(
      `<details><summary>Job log: ${lastLog.label}</summary>`,
      '',
      renderCodeBlock(renderJobLog(lastLog.log)),
      '',
      '</details>',
      '',
    );
  }

  return lines.join('\n');
}

/**
 * Publishes a report: to the job summary in GitHub Actions, otherwise to the console. Once the job summary is nearly
 * full, a report goes to the job log instead.
 *
 * @param markdown - The report
 */
export async function publishReport(markdown: string): Promise<void> {
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary === undefined || summary === '') {
    console.error(markdown);
    return;
  }

  const size = await stat(summary).then(
    (stats) => stats.size,
    () => 0,
  );
  if (size + Buffer.byteLength(markdown) > SUMMARY_BUDGET_BYTES) {
    console.error(markdown);
    await appendFile(summary, 'One more failure report is in the job log: the job summary is full.\n\n');
    return;
  }

  await appendFile(summary, `${markdown}\n`);
}
