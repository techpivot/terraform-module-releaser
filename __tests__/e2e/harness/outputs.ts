import type { ChangedModuleOutput } from '@/types';

/** What the sandbox workflow prints in front of the action's outputs, on a line of its own in the job log. */
export const OUTPUTS_MARKER = 'e2e-outputs:';

/** The action's outputs (see action.yml), each parsed from its JSON. */
export interface ActionOutputs {
  'changed-module-names': string[];
  'changed-module-paths': string[];
  'changed-modules-map': Record<string, ChangedModuleOutput>;
  'all-module-names': string[];
  'all-module-paths': string[];
  'all-modules-map': Record<string, { path: string; latestTag: string | null; latestTagVersion: string | null }>;
}

/**
 * Reads the action's outputs from the log of a sandbox workflow's job.
 *
 * Every log line starts with a timestamp. The log also shows the command that prints the outputs, so only a line where
 * the marker directly follows the timestamp counts.
 *
 * @param log - The job log
 * @returns The outputs
 * @throws {Error} When the log does not hold the outputs, or one of them is not JSON
 */
export function parseOutputs(log: string): ActionOutputs {
  const json = new RegExp(`^\\S+Z ${OUTPUTS_MARKER}(.*)$`, 'm').exec(log)?.[1];
  if (json === undefined) {
    throw new Error(`No line with ${OUTPUTS_MARKER} in the job log`);
  }

  const outputs = JSON.parse(json) as Record<string, string>;
  return Object.fromEntries(
    Object.entries(outputs).map(([name, value]) => [name, JSON.parse(value)]),
  ) as unknown as ActionOutputs;
}

/**
 * Reads the error messages from the log of a sandbox workflow's job. Of a message with several lines, only the first
 * counts.
 *
 * @param log - The job log
 * @returns The messages, in log order
 */
export function parseErrors(log: string): string[] {
  return Array.from(log.matchAll(/^\S+Z ##\[error\](.*)$/gm), ([, message]) => message);
}
