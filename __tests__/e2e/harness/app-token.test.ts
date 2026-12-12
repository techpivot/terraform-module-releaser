import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createAppJwt,
  GITHUB_API_VERSION,
  MISSING_APP_CREDENTIALS_MESSAGE,
  pinApiVersion,
  readAppCredentials,
  readEnv,
} from '@/tests/e2e/harness/app-token';
import { Octokit } from '@octokit/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A throwaway key in the format GitHub hands out (PKCS #1), generated per run
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const CLIENT_ID = 'Iv23liExample';

const decodeSegment = (segment = ''): unknown => JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));

describe('e2e/harness/app-token', () => {
  describe('createAppJwt()', () => {
    it('should sign an RS256 token, issued a minute back, that expires within ten minutes', () => {
      const now = Date.UTC(2026, 11, 11, 12, 0, 0);
      const nowSeconds = now / 1000;
      const [header, payload, signature = ''] = createAppJwt({ clientId: CLIENT_ID, privateKey }, now).split('.');

      expect(decodeSegment(header)).toEqual({ alg: 'RS256', typ: 'JWT' });
      expect(decodeSegment(payload)).toEqual({ iat: nowSeconds - 60, exp: nowSeconds + 540, iss: CLIENT_ID });
      expect(
        verify('sha256', Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, 'base64url')),
      ).toBe(true);
    });
  });

  describe('pinApiVersion()', () => {
    it('should name the API version in every request', async () => {
      const fetch = vi.fn(async (_url: string, _options: { headers: Record<string, string> }) => Response.json({}));
      const octokit = new Octokit({ request: { fetch } });
      pinApiVersion(octokit);

      await octokit.request('GET /');
      await octokit.request('POST /orgs/{org}/repos', { org: 'owner', name: 'repo' });

      const versions = fetch.mock.calls.map(([, options]) => options.headers['x-github-api-version']);
      expect(versions).toEqual([GITHUB_API_VERSION, GITHUB_API_VERSION]);
    });
  });

  describe('readEnv()', () => {
    it.each([
      { name: 'a set variable, trimmed', value: ' value\n', expected: 'value' },
      { name: 'an empty variable as unset', value: '', expected: undefined },
      { name: 'a blank variable as unset', value: '  ', expected: undefined },
      { name: 'a missing variable as unset', value: undefined, expected: undefined },
    ])('should read $name', ({ value, expected }) => {
      expect(readEnv({ NAME: value }, 'NAME')).toBe(expected);
    });
  });

  describe('readAppCredentials()', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'tmr-e2e-app-token-'));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it('should read the key from E2E_APP_PRIVATE_KEY', () => {
      expect(readAppCredentials({ E2E_APP_CLIENT_ID: CLIENT_ID, E2E_APP_PRIVATE_KEY: privateKey })).toEqual({
        clientId: CLIENT_ID,
        privateKey: privateKey.trim(),
      });
    });

    it('should read the key from the file that E2E_APP_PRIVATE_KEY_FILE names', () => {
      const keyFile = join(dir, 'app.pem');
      writeFileSync(keyFile, privateKey);

      expect(readAppCredentials({ E2E_APP_CLIENT_ID: CLIENT_ID, E2E_APP_PRIVATE_KEY_FILE: keyFile })).toEqual({
        clientId: CLIENT_ID,
        privateKey: privateKey.trim(),
      });
    });

    it.each([
      { name: 'nothing is set', env: {} },
      { name: 'the client ID is missing', env: { E2E_APP_PRIVATE_KEY: privateKey } },
      { name: 'the key is missing', env: { E2E_APP_CLIENT_ID: CLIENT_ID } },
      {
        name: 'every variable is empty',
        env: { E2E_APP_CLIENT_ID: '', E2E_APP_PRIVATE_KEY: '', E2E_APP_PRIVATE_KEY_FILE: '' },
      },
    ])('should fail with setup instructions when $name', ({ env }) => {
      expect(() => readAppCredentials(env)).toThrow(MISSING_APP_CREDENTIALS_MESSAGE);
    });

    it.each([
      { name: 'missing', content: undefined },
      { name: 'empty', content: '\n' },
    ])('should fail with setup instructions when the key file is $name', ({ content }) => {
      const keyFile = join(dir, 'app.pem');
      if (content !== undefined) {
        writeFileSync(keyFile, content);
      }

      expect(() => readAppCredentials({ E2E_APP_CLIENT_ID: CLIENT_ID, E2E_APP_PRIVATE_KEY_FILE: keyFile })).toThrow(
        MISSING_APP_CREDENTIALS_MESSAGE,
      );
    });

    it('should name the variable when the key file cannot be read', () => {
      // A directory cannot be read as a file, whoever runs the test
      expect(() => readAppCredentials({ E2E_APP_CLIENT_ID: CLIENT_ID, E2E_APP_PRIVATE_KEY_FILE: dir })).toThrow(
        /^Cannot read E2E_APP_PRIVATE_KEY_FILE: EISDIR/,
      );
    });
  });
});
