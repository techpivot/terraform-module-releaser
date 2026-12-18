import { execFileSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';

/** A file of the action bundle: its path from the bundle's root, with `/` separators, and its bytes. */
export interface BundleFile {
  path: string;
  content: Buffer;
}

/** Larger than the action has ever been, small enough that a bloated artifact fails here rather than in an upload. */
const MAX_BUNDLE_BYTES = 32 * 1024 * 1024;

/**
 * Builds the action from the source in `root` into a new temporary directory.
 *
 * It runs the command `npm run package` runs, with another output directory, so `dist/` in the working tree stays as
 * release automation left it.
 *
 * @param root - Root of this repository
 * @returns The directory, holding `action.yml` and `dist/`; the caller removes it
 * @throws {Error} When the build fails; the message holds the compiler's output
 */
export function buildBundle(root: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'tmr-e2e-bundle-'));
  const ncc = createRequire(join(root, 'package.json')).resolve('@vercel/ncc/dist/ncc/cli.js');

  try {
    execFileSync(process.execPath, [ncc, 'build', 'src/index.ts', '--source-map', '-o', join(dir, 'dist')], {
      cwd: root,
      stdio: 'pipe',
    });
    copyFileSync(join(root, 'action.yml'), join(dir, 'action.yml'));
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }

  return dir;
}

/**
 * Reads a file of the bundle, refusing anything but a regular file.
 *
 * @param root - Root of the bundle
 * @param path - Path of the file, relative to `root`, with `/` separators
 * @returns The file
 * @throws {Error} When there is no such file, or it is a link, a directory, or any other kind of special file
 */
function readBundleFile(root: string, path: string): BundleFile {
  const fullPath = join(root, path);
  const stats = lstatSync(fullPath, { throwIfNoEntry: false });
  if (stats === undefined) {
    throw new Error(`No ${path} in the bundle at ${root}`);
  }
  if (!stats.isFile()) {
    throw new Error(`${path} in the bundle at ${root} is not a regular file`);
  }

  return { path, content: readFileSync(fullPath) };
}

/**
 * Reads the action bundle in `dir`: `action.yml` and every file under `dist/`, nothing else.
 *
 * `E2E_BUNDLE_DIR` can name a bundle that was built elsewhere, so the harness only ever treats the contents as data: it
 * uploads them to a sandbox repository and never imports or runs them. Links and special files are refused, so a crafted bundle cannot make the harness read a file from elsewhere on the
 * machine, and publish it.
 *
 * @param dir - Root of the bundle
 * @returns The files, sorted by path
 * @throws {Error} When a file is missing, is not a regular file, or the bundle is implausibly large
 */
export function readBundle(dir: string): BundleFile[] {
  const root = resolve(dir);
  const dist = join(root, 'dist');
  if (!lstatSync(dist, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`No dist/ directory in the bundle at ${root}`);
  }

  const files = [readBundleFile(root, 'action.yml')];
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    // Directories are walked; links and special files are refused by readBundleFile()
    if (!entry.isDirectory()) {
      files.push(readBundleFile(root, relative(root, join(entry.parentPath, entry.name)).replaceAll(sep, '/')));
    }
  }

  if (!files.some((file) => file.path === 'dist/index.js')) {
    throw new Error(`No dist/index.js in the bundle at ${root}`);
  }

  const size = files.reduce((total, file) => total + file.content.length, 0);
  if (size > MAX_BUNDLE_BYTES) {
    throw new Error(`The bundle at ${root} holds ${size} bytes, more than the ${MAX_BUNDLE_BYTES} allowed`);
  }

  return files.toSorted((a, b) => a.path.localeCompare(b.path));
}
