import { execFileSync } from 'node:child_process';
import type { ExecFileSyncOptions } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { getTerraformModuleFullReleaseChangelog } from '@/changelog';
import { config } from '@/config';
import { context } from '@/context';
import { getExecErrorMessage, getModuleSource, renderTemplate } from '@/utils/string';
import { generateTerraformDocs, installTerraformDocs } from '@/terraform-docs';
import type { TerraformModule } from '@/terraform-module';
import type { WikiGenerationResult, WikiStatus, WikiStatusResult } from '@/types';
import {
  BRANDING_WIKI,
  GITHUB_ACTIONS_BOT_NAME,
  MODULE_REF_MODE_SHA,
  MODULE_REF_MODE_TAG,
  PROJECT_URL,
  WIKI_FOOTER_FILENAME,
  WIKI_HOME_FILENAME,
  WIKI_SIDEBAR_FILENAME,
  WIKI_STATUS,
  WIKI_TITLE_REPLACEMENTS,
} from '@/utils/constants';
import { removeDirectoryContents } from '@/utils/file';
import { configureGitAuthentication, getGitHubActionsBotEmail } from '@/utils/github';
import { bufferedError, bufferedInfo, withBufferedLogs } from '@/utils/log-buffer';
import { endGroup, info, startGroup } from '@actions/core';
import pLimit from 'p-limit';
import which from 'which';

// Special subdirectory inside the primary repository where the wiki is checked out.
const WIKI_SUBDIRECTORY_NAME = '.wiki';

/**
 * Returns true if a wiki status represents a failure (any `FAILURE_*` status).
 *
 * Centralizes the "did the wiki check fail?" decision so it cannot drift between call sites (the release
 * plan comment header and the `hide-no-changes-pr-comment` nothing-to-report guard). The prefix check
 * intentionally covers every current and future `FAILURE_*` status, so a newly added failure mode can
 * never be silently treated as success (and have its error comment suppressed).
 *
 * @param {WikiStatus} status - The wiki status to evaluate.
 * @returns {boolean} Whether the status is a failure.
 */
export function isWikiCheckFailure(status: WikiStatus): boolean {
  return status.startsWith('FAILURE');
}

/**
 * Clones the wiki repository for the current GitHub repository into a specified subdirectory.
 *
 * This function constructs the wiki Git URL using the current repository context and executes
 * a `git clone` command with a depth of 1 to fetch only the latest commit. The subdirectory
 * for the wiki is created if it doesn't already exist. If the wiki does not exist or is not enabled,
 * an error will be caught and logged.
 *
 * Note: We clone using HTTPS using the credentials associated with the specified GITHUB_TOKEN.
 *
 * Unfortunately, there is no API endpoint provided by GitHub to programmatically enable the Wiki
 * feature or initialize the .wiki repository. The REST API can only interact with the Wiki once it
 * has been manually enabled.
 *
 * @throws {Error} If the `git clone` command fails due to issues such as the wiki not existing.
 * @throws {Error} If git is not found in PATH
 * @throws {Error} If authentication configuration fails
 */
export function checkoutWiki(): void {
  const wikiHtmlUrl = `${context.repoUrl}.wiki`;
  const wikiDirectory = resolve(context.workspaceDir, WIKI_SUBDIRECTORY_NAME);
  const execWikiOpts: ExecFileSyncOptions = {
    cwd: wikiDirectory,
    //stdio: 'inherit',
    stdio: ['inherit', 'inherit', 'pipe'], // stdin, stdout, stderr
  };

  startGroup(`Checking out wiki repository [${wikiHtmlUrl}]`);

  const gitPath = which.sync('git');

  info('Adding repository directory to the temporary git global config as a safe directory');
  execFileSync(gitPath, ['config', '--global', '--add', 'safe.directory', wikiDirectory], { stdio: 'inherit' });

  // Create directory if it doesn't exist
  if (!existsSync(wikiDirectory)) {
    mkdirSync(wikiDirectory);
  }

  // Initialize repository if needed
  const isExistingRepo = existsSync(join(wikiDirectory, '.git'));
  if (!isExistingRepo) {
    info('Initializing new repository');
    execFileSync(gitPath, ['init', '--initial-branch=master', wikiDirectory], execWikiOpts);
  }

  // Set or update the remote URL
  info('Configuring remote URL');
  const remoteOutput = execFileSync(gitPath, ['remote'], { cwd: wikiDirectory, encoding: 'utf8' }) || '';
  const hasRemote = remoteOutput.includes('origin');
  if (hasRemote) {
    execFileSync(gitPath, ['remote', 'set-url', 'origin', wikiHtmlUrl], execWikiOpts);
  } else {
    execFileSync(gitPath, ['remote', 'add', 'origin', wikiHtmlUrl], execWikiOpts);
  }

  info('Configuring authentication');
  configureGitAuthentication(gitPath, execWikiOpts);

  try {
    info('Fetching the repository');
    execFileSync(
      gitPath,
      [
        'fetch',
        '--no-tags',
        '--prune',
        '--no-recurse-submodules',
        '--depth=1',
        'origin',
        '+refs/heads/master*:refs/remotes/origin/master*',
        '+refs/tags/master*:refs/tags/master*',
      ],
      execWikiOpts,
    );

    execFileSync(gitPath, ['checkout', 'master'], execWikiOpts);

    info('Successfully checked out wiki repository');
  } finally {
    endGroup();
  }
}

/**
 * Determines the full wiki status for a set of Terraform modules.
 *
 * Performs a multi-stage check:
 * 1. Returns `DISABLED` if wiki generation is turned off via config.
 * 2. Attempts to clone/checkout the wiki repository — returns `FAILURE_CHECKOUT` on error.
 * 3. Installs terraform-docs — returns `FAILURE_TERRAFORM_DOCS_INSTALL` if installation fails.
 * 4. Runs a full wiki generation (files are written but not committed) to validate that terraform-docs can process every module — returns `FAILURE_TERRAFORM_DOCS_RUN` with per-module errors if any fail, or if any non-module-scoped error occurs.
 * 5. Returns `SUCCESS` if all stages pass.
 *
 * This function never throws; all errors are captured and returned as part of the result.
 *
 * @param {TerraformModule[]} terraformModules - All Terraform modules in the workspace.
 * @returns {Promise<WikiStatusResult>} The wiki status, including any error details. Possible status values:
 *   - `DISABLED`: Wiki generation is disabled by config.
 *   - `FAILURE_CHECKOUT`: Wiki checkout failed (see `errorMessage`).
 *   - `FAILURE_TERRAFORM_DOCS_INSTALL`: terraform-docs install failed (see `errorMessage`).
 *   - `FAILURE_TERRAFORM_DOCS_RUN`: terraform-docs run or wiki file generation failed (see `errorMessage`, `terraformDocsErrors`).
 *   - `SUCCESS`: All steps succeeded.
 */
export async function getWikiStatus(terraformModules: TerraformModule[]): Promise<WikiStatusResult> {
  if (config.disableWiki) {
    return { status: WIKI_STATUS.DISABLED };
  }

  try {
    checkoutWiki();
  } catch (err) {
    return { status: WIKI_STATUS.FAILURE_CHECKOUT, errorMessage: getExecErrorMessage(err) };
  }

  try {
    installTerraformDocs(config.terraformDocsVersion);
  } catch (err) {
    return { status: WIKI_STATUS.FAILURE_TERRAFORM_DOCS_INSTALL, errorMessage: getExecErrorMessage(err) };
  }

  try {
    const { moduleErrors } = await generateWikiFiles(terraformModules);
    if (moduleErrors.size > 0) {
      return {
        status: WIKI_STATUS.FAILURE_TERRAFORM_DOCS_RUN,
        errorMessage: `terraform-docs validation failed for ${moduleErrors.size} module${moduleErrors.size > 1 ? 's' : ''}`,
        terraformDocsErrors: moduleErrors,
      };
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err).trim();
    return {
      status: WIKI_STATUS.FAILURE_TERRAFORM_DOCS_RUN,
      errorMessage,
    };
  }

  return { status: WIKI_STATUS.SUCCESS };
}

/**
 * Generates a sanitized slug for a GitHub Wiki title by replacing specific characters in the
 * provided module name with visually similar substitutes to avoid path conflicts and improve display.
 * This function dynamically creates a regular expression from the keys in the `WIKI_TITLE_REPLACEMENTS`
 * map, ensuring any added replacements in the map will be automatically accounted for in future
 * conversions.
 *
 * **Important**: Refer to `WIKI_TITLE_REPLACEMENTS` in `constants.ts` to add or update replacement mappings.
 *
 * @param {string} moduleName - The original module name to be transformed into a GitHub Wiki-compatible slug.
 * @returns {string} - The modified module name, with specified characters replaced by corresponding entries
 * in the `WIKI_TITLE_REPLACEMENTS` map.
 *
 * @example
 * // Example usage:
 * // Assuming WIKI_TITLE_REPLACEMENTS = { '/': '∕', '-': '‒' }
 * const moduleName = 'my-module/name';
 * const wikiSlug = getWikiSlug(moduleName);
 * // Returns: "my‒module∕name"
 *
 * @remarks
 * This function avoids manual regex maintenance by dynamically building a character class from the keys in
 * `WIKI_TITLE_REPLACEMENTS`. To handle special characters in these keys, the `escapeForRegex` helper function
 * escapes regex metacharacters as needed.
 *
 * The `escapeForRegex` helper:
 * - Escapes metacharacters (e.g., `*`, `.`, `+`, `?`, `^`, `$`, `{`, `}`, `(`, `)`, `|`, `[`, `]`, `\`)
 *   to ensure they are interpreted literally within the regular expression.
 *
 * Dynamic regex creation:
 * - `Object.keys(WIKI_TITLE_REPLACEMENTS).map(escapeForRegex).join('')` generates an escaped sequence
 *   of characters for replacement and constructs a character class for the `pattern` regex.
 *
 * Replacement logic:
 * - `moduleName.replaceAll(pattern, match => WIKI_TITLE_REPLACEMENTS[match])` matches each specified character
 *   in `moduleName` and replaces it with the mapped character from `WIKI_TITLE_REPLACEMENTS`.
 */
function getWikiSlug(moduleName: string): string {
  const escapeForRegex = (char: string): string => {
    return char.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`); // Escape special characters for regex
  };

  const pattern = new RegExp(`[${Object.keys(WIKI_TITLE_REPLACEMENTS).map(escapeForRegex).join('')}]`, 'g');

  return moduleName.replaceAll(pattern, (match) => WIKI_TITLE_REPLACEMENTS[match]);
}

/**
 * Generates a URL to the wiki page for a given Terraform module.
 *
 * @param {string} moduleName - The name of the Terraform module. The function extracts the base name and
 *   removes the file extension (if any) to form the slug.
 * @param {boolean} [relative=true] - A flag indicating whether to return a relative URL
 *   (default) or an absolute URL.
 *   - If `true`, returns a relative URL based on the repository owner and name.
 *   - If `false`, uses the full repository URL from `context.repoUrl`.
 * @returns {string} - The full wiki link for the module based on the provided module name and URL
 *   type (relative or absolute).
 *
 * @example
 * // Returns a relative URL for a module
 * getWikiLink('terraform-aws-vpc'); // "/owner/repo/wiki/terraform-aws-vpc"
 *
 * @example
 * // Returns an absolute URL for a module
 * getWikiLink('aws/terraform-aws-vpc', false); // "https://github.com/owner/repo/wiki/terraform-aws-vpc"
 */
export function getWikiLink(moduleName: string, relative = true): string {
  let baseUrl: string;
  if (relative) {
    baseUrl = `/${context.repo.owner}/${context.repo.repo}`;
  } else {
    baseUrl = context.repoUrl;
  }

  return `${baseUrl}/wiki/${getWikiSlug(moduleName)}`;
}

/**
 * Writes content to a wiki file in the workspace wiki subdirectory.
 *
 * This function creates or overwrites a file in the wiki subdirectory with the
 * provided content and logs the generation of the file.
 *
 * @param {string} basename - The name of the file to create (including extension)
 * @param {string} content - The content to write to the file
 * @returns {Promise<string>} A promise that resolves to the full path of the created wiki file
 * @throws {Error} Throws an error if the file cannot be written (e.g., permission issues, invalid path)
 */
async function writeWikiFile(basename: string, content: string): Promise<string> {
  const wikiFile = join(context.workspaceDir, WIKI_SUBDIRECTORY_NAME, basename);
  await fsp.writeFile(wikiFile, content, 'utf8');
  return wikiFile;
}

/**
 * Generates the wiki file for a Terraform module.
 *
 * Orchestrates changelog retrieval, terraform-docs generation, content assembly,
 * and file writing for a single module's wiki page.
 *
 * @param {TerraformModule} terraformModule - The Terraform module to generate the wiki file for.
 * @returns {Promise<string>} The path to the wiki file that was written.
 */
async function generateWikiTerraformModule(terraformModule: TerraformModule): Promise<string> {
  const changelog = getTerraformModuleFullReleaseChangelog(terraformModule);
  const tfDocs = await generateTerraformDocs(terraformModule);
  const moduleSource = getModuleSource(context.repoUrl, config.useSSHSourceFormat);
  const latestTag = terraformModule.getLatestTag();

  // Determine the ref value and ref_comment based on config.moduleRefMode
  let ref = '';
  let refComment = '';

  switch (config.moduleRefMode) {
    case MODULE_REF_MODE_TAG:
      ref = latestTag ?? '';
      break;
    case MODULE_REF_MODE_SHA:
      ref = terraformModule.getLatestTagCommitSHA() ?? '';
      refComment = terraformModule.getLatestTagVersion() ? ` # ${terraformModule.getLatestTagVersion()}` : '';
      break;
    default:
      throw new Error(`Invalid module_ref_mode: ${config.moduleRefMode}`);
  }

  if (!ref) {
    bufferedInfo(`Warning: No ref available for module '${terraformModule.name}' (tag: '${latestTag}')`);
  }

  const usage = renderTemplate(config.wikiUsageTemplate, {
    module_name: terraformModule.name,
    latest_tag: latestTag,
    latest_tag_version_number: terraformModule.getLatestTagVersionNumber(),
    ref: ref,
    ref_comment: refComment,
    module_source: moduleSource,
    // Terraform rejects names that start with a digit
    module_name_terraform: terraformModule.name
      .replaceAll(/[^a-zA-Z0-9]/g, '_')
      .replace(/^\d/, '_$&')
      .toLowerCase(),
  });

  const content = [
    '# Usage\n',
    usage,
    '\n# Attributes\n',
    '<!-- BEGIN_TF_DOCS -->',
    tfDocs,
    '<!-- END_TF_DOCS -->',
    '\n# Changelog\n',
    changelog,
  ].join('\n');

  return await writeWikiFile(`${getWikiSlug(terraformModule.name)}.md`, content);
}

/**
 * Generates the Wiki sidebar with a list of Terraform modules, including changelog entries for each.
 *
 * This function generates a dynamic sidebar for the GitHub Wiki by iterating over the provided
 * Terraform modules, extracting their changelog content, and formatting it into a nested list
 * with relevant links to sections within each module's Wiki page (e.g., "Usage", "Attributes",
 * and "Changelog"). The generated content is then written to the `_Sidebar.md` file.
 *
 * @param {TerraformModule[]} terraformModules - An array of Terraform modules for which the Wiki
 *   sidebar will be updated. Each module contains the `moduleName`, and its changelog is fetched
 *   to generate sidebar entries.
 * @returns {Promise<string>} - A promise that resolves with the path of the sidebar file once it has been
 *   successfully updated and written.
 *
 * Function Details:
 * - Uses the `context.repo` object to get the repository owner and name for building links.
 * - The sidebar file is located in the `WIKI_DIRECTORY` and is named `_Sidebar.md`.
 * - For each module, it uses `getWikiLink()` to create the base link and `getModuleReleaseChangelog()`
 *   to extract relevant changelog headings (matching `##` or `###`).
 * - Headings are converted into valid HTML IDs and displayed as linked list items (`<li>`),
 *   limiting the number of changelog entries based on the configuration
 *   (`config.wikiSidebarChangelogMax`).
 * - Writes the final content, including links to Home and the module Wiki pages, to the sidebar file.
 *
 * Example Sidebar Entry:
 * ```
 * <li>
 *   <details>
 *     <summary><a href="/techpivot/terraform-modules-demo/wiki/random"><b>null/random</b></a></summary>
 *     <ul>
 *       <li><a href="/techpivot/terraform-modules-demo/wiki/random#usage">Usage</a></li>
 *       <li><a href="/techpivot/terraform-modules-demo/wiki/random#attributes">Attributes</a></li>
 *       <li><a href="/techpivot/terraform-modules-demo/wiki/random#changelog">Changelog</a>
 *         <ul>
 *            <li><a href="/techpivot/terraform-modules-demo/wiki/random#v120-2024-10-15">v1.2.0 (2024-10-15)</a></li>
 *            <li><a href="/techpivot/terraform-modules-demo/wiki/random#v110-2024-10-11">v1.1.0 (2024-10-11)</a></li>
 *            <li><a href="/techpivot/terraform-modules-demo/wiki/random#v100-2024-10-10">v1.0.0 (2024-10-10)</a></li>
 *         </ul>
 *       </li>
 *     </ul>
 *   </details>
 * </li>
 * ```
 */
async function generateWikiSidebar(terraformModules: TerraformModule[]): Promise<string> {
  const { owner, repo } = context.repo;
  const repoBaseUrl = `/${owner}/${repo}`;
  let moduleSidebarContent = '';

  for (const terraformModule of terraformModules) {
    // Get the baselink which is used throughout the sidebar
    const baselink = getWikiLink(terraformModule.name, true);

    // Generate module changelog string by limiting to wikiSidebarChangelogMax
    const changelogContent = getTerraformModuleFullReleaseChangelog(terraformModule);

    // Regex to capture all headings starting with '## ' on a single line
    // Note: Use ([^\n]+) Instead of (.+):
    // The pattern [^\n]+ matches one or more characters that are not a newline. This restricts matches
    // to a single line and reduces backtracking possibilities since it won't consume any newlines.
    // Note: The 'g' flag is required for matchAll
    const headingRegex = /^(?:#{2,3})\s+([^\n]+)/gm; // Matches '##' or '###' headings

    const changelogEntries = [];

    for (const headingMatch of changelogContent.matchAll(headingRegex)) {
      const heading = headingMatch[1].trim();

      // Convert heading into a valid ID string (keep only [a-zA-Z0-9-_]) But we need spaces to go to a '-'
      const idString = heading.replaceAll(/ +/g, '-').replaceAll(/[^a-zA-Z0-9-_]/g, '');

      // Append the entry to changelogEntries
      changelogEntries.push(
        `               <li><a href="${baselink}#${idString}">${heading.replaceAll('`', '')}</a></li>`,
      );
    }

    // Limit to the maximum number of changelog entries defined in config
    const limitedChangelogEntries = changelogEntries.slice(0, config.wikiSidebarChangelogMax).join('\n');

    // Wrap changelog in <ul> if it's not empty
    let changelog = '</li>';
    if (limitedChangelogEntries.length > 0) {
      changelog = `\n          <ul>\n${limitedChangelogEntries}\n          </ul>\n        </li>`;
    }

    moduleSidebarContent += [
      '\n  <li>',
      '    <details>',
      `      <summary><a href="${baselink}"><b>${terraformModule.name}</b></a></summary>`,
      '      <ul>',
      `        <li><a href="${baselink}#usage">Usage</a></li>`,
      `        <li><a href="${baselink}#attributes">Attributes</a></li>`,
      `        <li><a href="${baselink}#changelog">Changelog</a>${changelog}`,
      '      </ul>',
      '    </details>',
      '  </li>',
    ].join('\n');
  }

  const content = `[Home](${repoBaseUrl}/wiki/Home)\n\n## Terraform Modules\n\n<ul>${moduleSidebarContent}\n</ul>`;

  return await writeWikiFile(WIKI_SIDEBAR_FILENAME, content);
}

/**
 * Generates the `_Footer.md` file in the wiki directory to maintain consistent branding content.
 *
 * This function checks whether branding is enabled:
 * - If branding is disabled, the function exits early without making any changes.
 * - If branding is enabled, it creates or updates the `_Footer.md` file with the specified branding content.
 *
 * @returns {Promise<string | undefined>} A promise that resolves to the footer file path if updated, or undefined if no update is necessary.
 * @throws {Error} Logs an error if the file creation or update fails.
 */
async function generateWikiFooter(): Promise<string | undefined> {
  if (config.disableBranding) {
    info('Skipping footer generation as branding is disabled');
    return;
  }

  return await writeWikiFile(WIKI_FOOTER_FILENAME, BRANDING_WIKI);
}

/**
 * Generates the Home.md file for the Terraform Modules Wiki.
 *
 * This function creates a Markdown file that serves as an index for all available Terraform modules,
 * providing an overview of their functionality and the latest versions. It includes sections for current
 * modules, usage instructions, and contribution guidelines.
 *
 * @param {TerraformModule[]} terraformModules - An array of TerraformModule classes containing the
 *                                                names and latest version tags of the modules.
 * @returns {Promise<string>} A promise that resolves to the path of the generated Home.md file.
 * @throws {Error} Throws an error if the file writing operation fails.
 */
async function generateWikiHome(terraformModules: TerraformModule[]): Promise<string> {
  const content = [
    '# Terraform Modules Home',
    '\nWelcome to the Terraform Modules Wiki! This page serves as an index for all the available Terraform modules,',
    'providing an overview of their functionality and the latest versions.',
    '\n## Current Terraform Modules',
    '\n| Module Name | Latest Version |',
    '| -- | -- |',
    terraformModules
      .map(
        (terraformModule) =>
          `| [${terraformModule.name}](${getWikiLink(terraformModule.name, true)}) | ${terraformModule.getLatestTagVersion()} |`,
      )
      .join('\n'),
    '\n## How to Use',
    '\nEach module listed above can be imported into your Terraform configurations. For detailed instructions on',
    'usage and examples, refer to the documentation links provided in the table.',
    '\n## Contributing',
    'If you would like to contribute to these modules or report issues, please visit the ',
    `[GitHub Repository](${context.repoUrl}) for more information.`,
    '\n---',
    `\n*This wiki is automatically generated as part of the [Terraform Module Releaser](${PROJECT_URL}) project.`,
    'For the latest updates, please refer to the individual module documentation links above.*',
  ].join('\n');

  return await writeWikiFile(WIKI_HOME_FILENAME, content);
}

/**
 * Generates all wiki files for the given Terraform modules.
 *
 * Clears the wiki directory (preserving `.git`), then generates per-module wiki pages,
 * Home, Sidebar, and Footer files in parallel using `pLimit`. Per-module terraform-docs
 * errors are captured and returned (not thrown) so callers can decide how to handle them.
 *
 * @param {TerraformModule[]} terraformModules - A list of Terraform modules to generate wiki files for.
 * @returns {Promise<WikiGenerationResult>} The generated file paths and any per-module errors.
 */
export async function generateWikiFiles(terraformModules: TerraformModule[]): Promise<WikiGenerationResult> {
  const startTime = performance.now();
  startGroup('Generating wiki files');

  try {
    // Clears the contents of the Wiki directory to ensure no stale content remains,
    // as the Wiki is fully regenerated during each run.
    //
    // This process:
    // - Logs the cleanup action for tracking purposes.
    // - Removes all files and directories within `WIKI_DIRECTORY` except `.git`,
    //   which is preserved to maintain version control and Git history.
    //
    // This approach supports:
    // - Ensuring the Wiki remains up-to-date without leftover or outdated files.
    // - Avoiding conflicts or unexpected results due to stale data.
    info('Removing existing wiki files...');
    removeDirectoryContents(join(context.workspaceDir, WIKI_SUBDIRECTORY_NAME), ['.git']);

    // Set parallelism to slightly more than the number of CPU cores to ensure
    // CPU-bound tasks (e.g., regex) and I/O-bound tasks (file writing)
    // are handled efficiently, keeping the pipeline saturated.
    const parallelism = cpus().length + 2;

    info(`Using parallelism: ${parallelism}`);

    const limit = pLimit(parallelism);
    const moduleErrors = new Map<string, string>();
    const moduleTasks = terraformModules.map((module) => {
      return limit(() =>
        withBufferedLogs(async () => {
          try {
            return await generateWikiTerraformModule(module);
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            bufferedError(`[${module.name}] ${message}`);
            moduleErrors.set(module.name, message);
            return;
          }
        }),
      );
    });

    const sharedWikiTasks = [
      limit(async () => await generateWikiHome(terraformModules)),
      limit(async () => await generateWikiSidebar(terraformModules)),
      limit(async () => await generateWikiFooter()),
    ];

    const generatedFiles = await Promise.all([...moduleTasks, ...sharedWikiTasks]);
    const updatedFiles = generatedFiles.filter((file): file is string => typeof file === 'string');

    info('Wiki files generated:');
    info(JSON.stringify(updatedFiles, null, 2));

    const totalElapsed = ((performance.now() - startTime) / 1000).toFixed(2);
    info(`Total wiki generation time: ${totalElapsed}s`);

    return { updatedFiles, moduleErrors };
  } finally {
    endGroup();
  }
}

/**
 * Commits and pushes changes to the wiki repository.
 *
 * This function checks for any changes in the wiki directory. If changes are found,
 * it configures git, commits them with a message derived from the pull request, and
 * pushes them to the remote wiki repository. If no changes are detected, it logs a
 * message and exits gracefully without creating a commit.
 *
 * @returns {Promise<void>}
 */
export async function commitAndPushWikiChanges(): Promise<void> {
  startGroup('Committing and pushing changes to wiki');

  try {
    const { prNumber, prTitle } = context;

    // Note: We originally used the PR title and PR body to create the commit message; however, due to the way
    // GitHub formats the commits/revision history for the Wiki it's designed to be smaller and thus we use
    // the PR title for now.
    // Ref: https://github.com/techpivot/terraform-modules-demo/wiki/aws%E2%88%95s3%E2%80%92bucket%E2%80%92object/_history
    // Ref: https://github.com/techpivot/terraform-module-releaser/issues/95
    const commitMessage = `PR #${prNumber} - ${prTitle}`.trim();
    const wikiDirectory = resolve(context.workspaceDir, WIKI_SUBDIRECTORY_NAME);
    const execWikiOpts: ExecFileSyncOptions = { cwd: wikiDirectory, stdio: 'inherit' };
    const gitPath = which.sync('git');

    // Check if there are any changes (otherwise add/commit/push will error)
    info('Checking for changes in wiki repository');
    const status = execFileSync(gitPath, ['status', '--porcelain'], { cwd: wikiDirectory });
    info(`git status output: ${status.toString().trim()}`);

    if (status !== null && status.toString().trim() !== '') {
      // There are changes, commit and push
      const githubActionsBotEmail = await getGitHubActionsBotEmail();

      for (const cmd of [
        ['config', '--local', 'user.name', GITHUB_ACTIONS_BOT_NAME],
        ['config', '--local', 'user.email', githubActionsBotEmail],
        ['add', '.'],
        ['commit', '-m', commitMessage.trim()],
        ['push', 'origin'],
      ]) {
        execFileSync(gitPath, cmd, execWikiOpts);
      }

      info('Changes committed and pushed to wiki repository');
    } else {
      info('No changes detected, skipping commit and push');
    }
  } finally {
    endGroup();
  }
}
