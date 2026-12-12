import { sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Octokit } from '@octokit/core';
import { RequestError } from '@octokit/request-error';

/**
 * Credentials of the GitHub App that the end-to-end tests act as.
 *
 * The App is installed on the sandbox organization only, so neither the key nor the tokens made from it can reach this
 * repository or any other outside that organization.
 */
export interface AppCredentials {
  clientId: string;
  privateKey: string;
}

/** Organization that holds the throwaway repositories, unless `E2E_ORG` names another. */
export const DEFAULT_SANDBOX_ORG = 'terraform-module-releaser-sandbox';

/** User agent of every request the harness makes. */
export const E2E_USER_AGENT = 'terraform-module-releaser-e2e';

/**
 * REST API version of every request the harness makes. A request that names none gets 2022-11-28, which GitHub supports
 * until March 10, 2028, and Octokit logs a warning about that for some endpoints.
 */
export const GITHUB_API_VERSION = '2026-03-10';

/** Thrown by {@link readAppCredentials}. Says what to do, because the reader is usually setting the suite up. */
export const MISSING_APP_CREDENTIALS_MESSAGE = [
  'The end-to-end tests act as the GitHub App installed on the sandbox organization, and need its credentials:',
  '  - E2E_APP_CLIENT_ID: the client ID of the App',
  '  - E2E_APP_PRIVATE_KEY_FILE: the path of its private key (.pem), or E2E_APP_PRIVATE_KEY: the key itself',
  'The dev container gets both from the host when it starts: E2E_APP_CLIENT_ID from a login profile, and the key from',
  '~/.config/terraform-module-releaser/e2e-app-key.pem. See docs/testing.md ("End-to-end tests").',
].join('\n');

/**
 * Reads an environment variable, counting an empty value as unset.
 *
 * @param env - The environment
 * @param name - Name of the variable
 * @returns The trimmed value, or `undefined` when the variable is unset or empty
 */
export function readEnv(env: NodeJS.ProcessEnv, name: string): string | undefined {
  return env[name]?.trim() || undefined;
}

/**
 * Reads the App's private key from a file.
 *
 * A missing or empty file counts as no key: the dev container always names the file, whether or not the host has a key.
 *
 * @param path - Path of the `.pem` file
 * @returns The key, or `undefined` when the file is missing or empty
 * @throws {Error} When the file cannot be read; the message names the file and never holds any of its contents
 */
function readKeyFile(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8').trim() || undefined;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }

    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot read E2E_APP_PRIVATE_KEY_FILE: ${reason}`, { cause: error });
  }
}

/**
 * Reads the App credentials from the environment. The key is never logged, and no error message contains it.
 *
 * @param env - Environment with `E2E_APP_CLIENT_ID`, and `E2E_APP_PRIVATE_KEY` or `E2E_APP_PRIVATE_KEY_FILE`
 * @returns The credentials
 * @throws {Error} When a variable is missing, or the key file cannot be read
 */
export function readAppCredentials(env: NodeJS.ProcessEnv): AppCredentials {
  const clientId = readEnv(env, 'E2E_APP_CLIENT_ID');
  const keyFile = readEnv(env, 'E2E_APP_PRIVATE_KEY_FILE');
  const privateKey = readEnv(env, 'E2E_APP_PRIVATE_KEY') ?? (keyFile && readKeyFile(keyFile));

  if (clientId === undefined || !privateKey) {
    throw new Error(MISSING_APP_CREDENTIALS_MESSAGE);
  }

  return { clientId, privateKey };
}

/**
 * Creates the JSON Web Token that a GitHub App authenticates with, signed with the App's private key (RS256).
 *
 * @param credentials - The App's client ID, which GitHub accepts as the issuer, and its private key
 * @param now - The current time in milliseconds; tests pin it
 * @returns The token, which expires nine minutes from `now`
 * @see https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app
 */
export function createAppJwt({ clientId, privateKey }: AppCredentials, now: number = Date.now()): string {
  // Issued a minute back to allow for clock drift; GitHub refuses tokens that expire more than ten minutes after that
  const issuedAt = Math.floor(now / 1000) - 60;
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iat: issuedAt, exp: issuedAt + 600, iss: clientId })}`;
  const signature = sign('sha256', Buffer.from(unsigned), privateKey).toString('base64url');

  return `${unsigned}.${signature}`;
}

/**
 * Makes a client name {@link GITHUB_API_VERSION} in every request.
 *
 * @param octokit - The client
 */
export function pinApiVersion(octokit: Pick<Octokit, 'hook'>): void {
  octokit.hook.before('request', (options) => {
    options.headers['x-github-api-version'] = GITHUB_API_VERSION;
  });
}

/**
 * Exchanges the App credentials for an installation token of the sandbox organization.
 *
 * @param credentials - The App credentials
 * @param org - The sandbox organization
 * @returns The token: valid for an hour, with the permissions the App was granted on that organization
 * @throws {Error} When GitHub refuses the credentials, or the App is not installed on the organization
 */
export async function createInstallationToken(credentials: AppCredentials, org: string): Promise<string> {
  const app = new Octokit({ auth: createAppJwt(credentials), userAgent: E2E_USER_AGENT });
  pinApiVersion(app);

  try {
    const { data: installation } = await app.request('GET /orgs/{org}/installation', { org });
    const { data } = await app.request('POST /app/installations/{installation_id}/access_tokens', {
      installation_id: installation.id,
    });

    return data.token;
  } catch (error) {
    if (error instanceof RequestError && error.status === 401) {
      throw new Error('GitHub refused the App credentials: check E2E_APP_CLIENT_ID and the private key', {
        cause: error,
      });
    }
    if (error instanceof RequestError && error.status === 404) {
      throw new Error(`The GitHub App is not installed on the ${org} organization`, { cause: error });
    }

    throw error;
  }
}
