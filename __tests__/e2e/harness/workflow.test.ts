import { execFileSync } from 'node:child_process';
import { parseOutputs } from '@/tests/e2e/harness/outputs';
import { renderRunName, renderWorkflow, type WorkflowOptions } from '@/tests/e2e/harness/workflow';
import * as yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';

interface WorkflowStep {
  name: string;
  uses?: string;
  with?: Record<string, string>;
  if?: string;
  shell?: string;
  env?: Record<string, string>;
  run?: string;
}

interface Workflow {
  'run-name': string;
  on: unknown;
  permissions: unknown;
  jobs: { release: { 'runs-on': string; steps: WorkflowStep[] } };
}

const ACTION_REF = `sandbox/action@${'0'.repeat(40)}`;

const loadWorkflow = (options?: WorkflowOptions) => yaml.load(renderWorkflow(ACTION_REF, options)) as Workflow;

describe('e2e/harness/workflow', () => {
  describe('renderWorkflow()', () => {
    it('should run the action under test on the pull request events of the README example', () => {
      const workflow = loadWorkflow();

      expect(workflow.on).toEqual({
        pull_request: { types: ['opened', 'reopened', 'synchronize', 'closed'], branches: ['main'] },
      });
      expect(workflow.permissions).toEqual({ contents: 'write', 'pull-requests': 'write' });
      expect(workflow.jobs.release.steps[1]).toEqual({
        name: 'Terraform Module Releaser',
        id: 'releaser',
        uses: ACTION_REF,
      });
    });

    it('should give the token read access only when asked to', () => {
      expect(loadWorkflow({ permissions: 'read' }).permissions).toEqual({ contents: 'read', 'pull-requests': 'read' });
    });

    it('should run on Linux unless a scenario asks for Windows', () => {
      expect(loadWorkflow().jobs.release['runs-on']).toBe('ubuntu-latest');
      expect(loadWorkflow({ runsOn: 'windows-latest' }).jobs.release['runs-on']).toBe('windows-latest');
    });

    it('should pin actions/checkout to a commit, which the sandbox organization requires', () => {
      expect(loadWorkflow().jobs.release.steps[0]?.uses).toMatch(/^actions\/checkout@[0-9a-f]{40}$/);
    });

    it('should pass every input as the string the action reads', () => {
      const workflow = loadWorkflow({
        inputs: { 'disable-wiki': true, 'wiki-sidebar-changelog-max': 3, 'default-first-tag': 'v0.1.0' },
      });

      expect(workflow.jobs.release.steps[1]?.with).toEqual({
        'disable-wiki': 'true',
        'wiki-sidebar-changelog-max': '3',
        'default-first-tag': 'v0.1.0',
      });
    });

    it('should print the outputs of the action step the way parseOutputs() reads them', () => {
      const step = loadWorkflow().jobs.release.steps.at(-1);
      expect(step?.if).toBe('always()');
      // The script is for bash, which is not the default on Windows
      expect(step?.shell).toBe('bash');
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub Actions expression, not a JavaScript template
      expect(step?.env).toEqual({ OUTPUTS: '${{ toJSON(steps.releaser.outputs) }}' });

      // GitHub's toJSON() indents the object, as JSON.stringify() does here
      const outputs = { 'all-module-names': '["modules/kms"]', 'all-modules-map': '{\n  "modules/kms": {}\n}' };
      const printed = execFileSync('bash', ['-c', step?.run ?? ''], {
        encoding: 'utf8',
        env: { ...process.env, OUTPUTS: JSON.stringify(outputs, null, 2) },
      });

      expect(parseOutputs(`2026-12-11T23:42:25.1234567Z ${printed}`)).toEqual({
        'all-module-names': ['modules/kms'],
        'all-modules-map': { 'modules/kms': {} },
      });
    });

    it('should name each run the way renderRunName() does', () => {
      // What GitHub puts in for each expression, for a push to pull request #7
      const values: Record<string, string> = {
        'github.event.action': 'synchronize',
        'github.event.pull_request.number': '7',
        'github.event.pull_request.head.sha': '0123abc',
      };
      const runName = loadWorkflow()['run-name'].replaceAll(
        /\$\{\{ ([^}]*) \}\}/g,
        (_, expression: string) => values[expression] ?? `<unknown ${expression}>`,
      );

      expect(runName).toBe(renderRunName('synchronize', 7, '0123abc'));
    });
  });
});
