import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as yaml from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * Guards the Node.js version alignment contract described in docs/node.md.
 *
 * Two worlds must stay coherent:
 * - Runtime world: action.yml `runs.using` defines the production runtime. `engines.node` and `@types/node` must
 *   anchor to that major so the compiler rejects APIs the GitHub Actions runner doesn't have.
 * - Dev world: `.node-version` and the devcontainer image pin the same major as the production runtime (parity
 *   policy), so local tests and CI execute on the line consumers run.
 *
 * It also guards two silent failure modes:
 * - The devcontainer image keeps its Node in /usr/local/bin but puts nvm's /usr/local/share/nvm/current/bin first on
 *   PATH. Re-adding the devcontainers `node` feature installs a second Node through nvm that shadows the image's —
 *   matching neither the image tag nor .node-version, with no error anywhere.
 * - tsconfig `lib` decides which built-ins the compiler believes exist. Left out, the compiler default adds the
 *   browser typings, so `window` or a stray `name` type-checks and then throws on the runner. An `ESNext` name widens
 *   with every TypeScript update until it admits built-ins the runtime's V8 does not have. A dated edition can be the
 *   wrong one too: an older one rejects built-ins the runner has, a newer one admits built-ins it lacks.
 */

const readRepoFile = (relativePath: string): string => fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');

interface ActionYmlRuns {
  runs: { using: string };
}

interface DevcontainerJson {
  name?: string;
  image?: string;
  features?: Record<string, unknown>;
  initializeCommand?: string;
  containerEnv?: Record<string, string>;
  remoteEnv?: Record<string, string>;
}

interface PackageJson {
  engines?: { node?: string };
  devDependencies?: Record<string, string>;
}

interface TsconfigJson {
  compilerOptions?: { lib?: string[] };
}

const actionYml = yaml.load(readRepoFile('action.yml')) as ActionYmlRuns;
const devcontainer = JSON.parse(readRepoFile('.devcontainer/devcontainer.json')) as DevcontainerJson;
const packageJson = JSON.parse(readRepoFile('package.json')) as PackageJson;
const tsconfig = JSON.parse(readRepoFile('tsconfig.json')) as TsconfigJson;
const nodeVersionFile = readRepoFile('.node-version').trim();

const runtimeMajor = Number(/^node(\d+)$/.exec(actionYml.runs.using)?.[1]);
const devMajor = Number(/^(\d+)/.exec(nodeVersionFile)?.[1]);

/**
 * The newest dated ECMAScript edition each Actions runtime has in full (docs/node.md, "The `lib` setting").
 *
 * A runtime major without an entry fails the lib test on purpose: at a runtime bump the edition has to be looked up
 * for the new Node line, not inherited from the old one.
 */
const LIB_EDITION_BY_RUNTIME_MAJOR: Record<number, string> = { 24: 'ES2025' };

describe('node version alignment', () => {
  it('should declare a nodeXX production runtime in action.yml', () => {
    expect(actionYml.runs.using).toMatch(/^node\d+$/);
    expect(runtimeMajor).not.toBeNaN();
  });

  it('should pin the engines.node floor to the production runtime major', () => {
    const floorMajor = Number(/^>=\s*(\d+)/.exec(packageJson.engines?.node ?? '')?.[1]);
    expect(floorMajor).toBe(runtimeMajor);
  });

  it('should pin @types/node to the production runtime major so post-runtime APIs fail typecheck', () => {
    const typesSpec = packageJson.devDependencies?.['@types/node'] ?? '';
    const typesMajor = Number(/^[\^~]?(\d+)/.exec(typesSpec)?.[1]);
    expect(typesMajor).toBe(runtimeMajor);
  });

  it('should pin .node-version to the production runtime major as a bare major (parity policy)', () => {
    expect(nodeVersionFile).toMatch(/^\d+$/);
    expect(devMajor).toBe(runtimeMajor);
  });
});

describe('tsconfig lib alignment', () => {
  const lib = tsconfig.compilerOptions?.lib ?? [];

  it('should set lib explicitly, because the compiler default adds browser typings the runner does not have', () => {
    expect(lib).not.toHaveLength(0);
  });

  it('should list only dated ECMAScript editions in lib, never browser typings or ESNext names', () => {
    const undated = lib.filter((entry) => !/^es20\d\d(?:\.\w+)?$/i.test(entry));
    expect(undated).toEqual([]);
  });

  it('should set lib to exactly the edition the production runtime has in full, neither older nor newer', () => {
    const edition = LIB_EDITION_BY_RUNTIME_MAJOR[runtimeMajor];
    expect(edition, `no lib edition recorded for node${runtimeMajor}: add it to LIB_EDITION_BY_RUNTIME_MAJOR`).toEqual(
      expect.any(String),
    );
    expect(lib.map((entry) => entry.toUpperCase())).toEqual([edition]);
  });
});

describe('devcontainer alignment', () => {
  it('should use a javascript-node image whose tag matches .node-version', () => {
    const image = devcontainer.image ?? '';
    expect(image).toMatch(/^mcr\.microsoft\.com\/devcontainers\/javascript-node:/);

    const imageMajor = Number(/:(\d+)/.exec(image)?.[1]);
    expect(imageMajor).toBe(devMajor);
  });

  it('should not re-add the devcontainers node feature, which silently shadows the image Node via nvm PATH order', () => {
    const featureIds = Object.keys(devcontainer.features ?? {});
    const nodeFeatures = featureIds.filter((id) => /\/features\/node(?::|@|$)/.test(id));
    expect(nodeFeatures).toEqual([]);
  });
});

/**
 * Guards the GitHub token hand-off described in docs/testing.md ("GitHub token").
 *
 * `initializeCommand` runs on the host and writes the host's GitHub CLI token to a file in the workspace, the one
 * folder the host and the container share. `GITHUB_TOKEN_FILE` tells the tests in the container where that file is.
 * Two things keep this safe: the file can never be committed, and the host command can never stop the container from
 * starting.
 */
describe('devcontainer GitHub token hand-off', () => {
  /** Where initializeCommand leaves the token, relative to the workspace folder. */
  const HANDOFF_FILE = '.devcontainer/.github-token';
  const initializeCommand = devcontainer.initializeCommand ?? '';

  it('should keep the hand-off file out of Git', () => {
    // Read from .gitignore instead of asking `git check-ignore`, so the suite needs neither git nor a clone.
    const rules = readRepoFile('.gitignore')
      .split('\n')
      .map((line) => line.trim());

    expect(rules).toContain(HANDOFF_FILE);
    // The last matching rule wins in .gitignore, so a "!" rule for this folder or file would bring the file back.
    expect(rules.filter((rule) => rule.startsWith('!') && /devcontainer|github-token/.test(rule))).toEqual([]);
  });

  it('should end initializeCommand in "|| exit 0", so a host where it fails still starts the container', () => {
    expect(initializeCommand).toMatch(/ \|\| exit 0$/);
  });

  it('should point GITHUB_TOKEN_FILE at the hand-off file in the container workspace', () => {
    const tokenFile = devcontainer.containerEnv?.GITHUB_TOKEN_FILE ?? '';

    expect(tokenFile.replace(/^\$\{containerWorkspaceFolder\}\//, '')).toBe(HANDOFF_FILE);
  });

  it('should still forward GITHUB_TOKEN from the host environment for hosts that set one', () => {
    expect(devcontainer.remoteEnv?.GITHUB_TOKEN ?? '').toMatch(/^\$\{localEnv:GITHUB_TOKEN\}$/);
  });

  // The command is a POSIX shell line. On a Windows host without WSL it fails, which is what "|| exit 0" is for.
  describe.skipIf(process.platform === 'win32')('initializeCommand', () => {
    const FAKE_TOKEN = 'from-host-gh';
    const PRINT_TOKEN = `[ "$*" = "auth token --hostname github.com" ] && echo ${FAKE_TOKEN}`;

    let workspace: string;
    let handoffFile: string;

    /** Finds a program on the real PATH. */
    const findOnPath = (program: string): string => {
      const directories = (process.env.PATH ?? '').split(path.delimiter);
      const found = directories.map((directory) => path.join(directory, program)).find((file) => fs.existsSync(file));
      if (!found) {
        throw new Error(`${program} is not on PATH`);
      }
      return found;
    };

    /**
     * Runs the command from devcontainer.json the way the Dev Containers tooling runs it on Linux and macOS: through
     * `/bin/sh -c`, in the workspace folder. Its only PATH entry is a directory that holds `rm`, plus a stand-in `gh`
     * when a script is given, so the tests do not depend on this machine's GitHub CLI or login.
     */
    const runInitializeCommand = (ghScript?: string): string => {
      const bin = fs.mkdtempSync(path.join(workspace, 'bin-'));
      fs.symlinkSync(findOnPath('rm'), path.join(bin, 'rm'));
      if (ghScript !== undefined) {
        fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\n${ghScript}\n`, { mode: 0o755 });
      }
      return execFileSync('/bin/sh', ['-c', initializeCommand], {
        cwd: workspace,
        env: { PATH: bin },
        encoding: 'utf8',
        stdio: 'pipe',
      });
    };

    beforeEach(() => {
      workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'devcontainer-token-'));
      handoffFile = path.join(workspace, HANDOFF_FILE);
      fs.mkdirSync(path.dirname(handoffFile));
    });

    afterEach(() => {
      fs.rmSync(workspace, { recursive: true, force: true });
    });

    it('should write the GitHub CLI token to an owner-only hand-off file without printing it', () => {
      const output = runInitializeCommand(PRINT_TOKEN);

      expect(fs.readFileSync(handoffFile, 'utf8')).toBe(`${FAKE_TOKEN}\n`);
      expect(fs.statSync(handoffFile).mode & 0o777).toBe(0o600);
      expect(output).toBe('');
    });

    it('should make an older hand-off file with looser permissions owner-only again', () => {
      // umask only applies to a file that is being created, so the command has to replace the file, not reuse it.
      fs.writeFileSync(handoffFile, 'left-by-an-earlier-run\n');
      fs.chmodSync(handoffFile, 0o644);

      runInitializeCommand(PRINT_TOKEN);

      expect(fs.readFileSync(handoffFile, 'utf8')).toBe(`${FAKE_TOKEN}\n`);
      expect(fs.statSync(handoffFile).mode & 0o777).toBe(0o600);
    });

    it.each([
      { name: 'the GitHub CLI is not installed', ghScript: undefined },
      { name: 'the GitHub CLI is logged out', ghScript: 'echo "no oauth token found for github.com" >&2; exit 1' },
      { name: 'the GitHub CLI prints nothing', ghScript: 'exit 0' },
    ])('should succeed, and clear an older token, when $name', ({ ghScript }) => {
      fs.writeFileSync(handoffFile, 'left-by-an-earlier-run\n');

      expect(() => runInitializeCommand(ghScript)).not.toThrow();
      expect(fs.readFileSync(handoffFile, 'utf8')).toBe('');
    });

    it('should succeed when the hand-off file cannot be written', () => {
      // A directory in the file's place defeats the write, whoever runs the test.
      fs.mkdirSync(handoffFile);

      expect(() => runInitializeCommand(PRINT_TOKEN)).not.toThrow();
    });
  });
});
