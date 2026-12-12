import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readBundle } from '@/tests/e2e/harness/bundle';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('e2e/harness/bundle', () => {
  describe('readBundle()', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'tmr-e2e-bundle-test-'));
      mkdirSync(join(dir, 'dist', 'nested'), { recursive: true });
      writeFileSync(join(dir, 'action.yml'), 'name: Terraform Module Releaser\n');
      writeFileSync(join(dir, 'dist', 'index.js'), 'export {};\n');
      writeFileSync(join(dir, 'dist', 'nested', 'chunk.js'), '// chunk\n');
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it('should read action.yml and every file under dist/, and nothing else', () => {
      writeFileSync(join(dir, 'package.json'), '{}\n');
      writeFileSync(join(dir, '.env'), 'TOKEN=secret\n');

      const files = readBundle(dir);

      expect(files.map((file) => file.path)).toEqual(['action.yml', 'dist/index.js', 'dist/nested/chunk.js']);
      expect(files[1]?.content.toString('utf8')).toBe('export {};\n');
    });

    it.each([
      { name: 'a file under dist/', path: 'dist/index.js' },
      { name: 'action.yml', path: 'action.yml' },
    ])('should refuse a link as $name, so a crafted bundle cannot publish a file from elsewhere', ({ path }) => {
      const outside = join(dir, 'outside.txt');
      writeFileSync(outside, 'secret\n');
      rmSync(join(dir, path));
      symlinkSync(outside, join(dir, path));

      expect(() => readBundle(dir)).toThrow(`${path} in the bundle at ${dir} is not a regular file`);
    });

    it.each([
      { name: 'dist/', path: 'dist', error: 'No dist/ directory' },
      { name: 'dist/index.js', path: 'dist/index.js', error: 'No dist/index.js' },
      { name: 'action.yml', path: 'action.yml', error: 'No action.yml' },
    ])('should fail without $name', ({ path, error }) => {
      rmSync(join(dir, path), { recursive: true });

      expect(() => readBundle(dir)).toThrow(`${error} in the bundle at ${dir}`);
    });
  });
});
