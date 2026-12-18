import { OUTPUTS_MARKER } from '@/tests/e2e/harness/outputs';

/** Path of the workflow in the sandbox repository. */
export const WORKFLOW_PATH = '.github/workflows/terraform-module-releaser.yml';

/**
 * `actions/checkout`, pinned to a commit like every action in this repository's workflows; the sandbox organization
 * refuses actions that are not pinned. Keep it in step with `.github/workflows/`.
 */
const CHECKOUT_ACTION = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1';

/** Id of the action step, which the step that prints its outputs refers to. */
const ACTION_STEP_ID = 'releaser';

/** The `pull_request` event activities the workflow runs on, as in the README's example. */
export type PullRequestAction = 'opened' | 'reopened' | 'synchronize' | 'closed';

/** Inputs of the action step, by input name. */
export type ActionInputs = Record<string, string | number | boolean>;

/** What a scenario can change about the workflow. */
export interface WorkflowOptions {
  inputs?: ActionInputs;
  /** Access of the workflow's token: `read` is all that some pull request runs get, whatever a workflow asks for. */
  permissions?: 'read' | 'write';
  /** Runner of the job. Only windows.e2e.ts uses Windows, which is slower: see docs/testing.md ("Structuring scenarios"). */
  runsOn?: 'ubuntu-latest' | 'windows-latest';
}

/**
 * Names a workflow run the way the sandbox workflow's `run-name` does: after the event activity, the pull request, and
 * its head commit. That is how the harness tells the runs of one pull request apart.
 *
 * @param action - The `pull_request` event activity
 * @param pullNumber - Number of the pull request
 * @param headSha - Head commit of the pull request when the event happened
 * @returns The run's display title
 */
export function renderRunName(action: PullRequestAction, pullNumber: number, headSha: string): string {
  return `${action} #${pullNumber} ${headSha}`;
}

/**
 * Renders the workflow of a sandbox repository: the README's example, running the action under test, and a last step that
 * prints the action's outputs for parseOutputs().
 *
 * @param actionRef - What `uses:` names to run the action under test
 * @param options - Inputs of the action step, access of the token, and the runner
 * @returns The workflow, as YAML
 */
export function renderWorkflow(
  actionRef: string,
  { inputs = {}, permissions = 'write', runsOn = 'ubuntu-latest' }: WorkflowOptions = {},
): string {
  // JSON strings are valid YAML scalars, so every value arrives as the string the action reads
  const withLines = Object.entries(inputs).map(
    ([name, value]) => `          ${name}: ${JSON.stringify(String(value))}`,
  );

  return [
    'name: Terraform Module Releaser',
    // Must match renderRunName()
    // biome-ignore lint/suspicious/noTemplateCurlyInString: GitHub Actions expressions, not a JavaScript template
    'run-name: "${{ github.event.action }} #${{ github.event.pull_request.number }} ${{ github.event.pull_request.head.sha }}"',
    'on:',
    '  pull_request:',
    '    types: [opened, reopened, synchronize, closed]',
    '    branches:',
    '      - main',
    'permissions:',
    `  contents: ${permissions}`,
    `  pull-requests: ${permissions}`,
    'jobs:',
    '  release:',
    `    runs-on: ${runsOn}`,
    '    timeout-minutes: 10',
    '    steps:',
    '      - name: Checkout code',
    `        uses: ${CHECKOUT_ACTION}`,
    '      - name: Terraform Module Releaser',
    `        id: ${ACTION_STEP_ID}`,
    `        uses: ${actionRef}`,
    ...(withLines.length > 0 ? ['        with:', ...withLines] : []),
    '      - name: Print outputs',
    '        if: always()',
    // Windows runners use PowerShell by default
    '        shell: bash',
    '        env:',
    `          OUTPUTS: \${{ toJSON(steps.${ACTION_STEP_ID}.outputs) }}`,
    // toJSON() spreads the object over several lines; line breaks inside an output are escaped, so these can go
    `        run: echo "${OUTPUTS_MARKER}\${OUTPUTS//$'\\n'/}"`,
    '',
  ].join('\n');
}
