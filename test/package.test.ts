import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Coverage burn 5 (2026-12-21): the package as npm ships it. Every other test
// imports from this checkout, where src/, node_modules/ and @playwright/test are
// all present, so a wrong `files` list or a stray Playwright import would only
// break consumers.

const repo = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as {
  exports: Record<string, string | Record<string, string>>;
  bin: Record<string, string>;
  main: string;
  types: string;
};

let packed: string[];
let app: string; // a consumer project WITHOUT @playwright/test
let installed: string;

beforeAll(() => {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const parsed = JSON.parse(out) as unknown;
  // npm prints an array; newer majors print an object keyed by package name
  const [entry] = (Array.isArray(parsed) ? parsed : Object.values(parsed as object)) as {
    files: { path: string }[];
  }[];
  packed = entry!.files.map((f) => f.path).sort();

  app = mkdtempSync(join(tmpdir(), 'test-kit-consumer-'));
  installed = join(app, 'node_modules/@dawn-studio/test-kit');
  for (const file of packed) {
    mkdirSync(join(installed, file, '..'), { recursive: true });
    cpSync(join(repo, file), join(installed, file));
  }
}, 60_000);
afterAll(() => rmSync(app, { recursive: true, force: true }));

const node = (code: string) =>
  spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: app, encoding: 'utf8' });

describe('the npm tarball', () => {
  it('contains every file that exports, bin, main and types point at', () => {
    const targets = [
      pkg.main,
      pkg.types,
      ...Object.values(pkg.bin),
      ...Object.values(pkg.exports).flatMap((e) => (typeof e === 'string' ? [e] : Object.values(e))),
    ].map((p) => posix.normalize(p));
    expect(targets.length).toBeGreaterThan(5);
    for (const target of targets) expect(packed, target).toContain(target);
  });

  it('ships only dist/, the README, the licence and package.json', () => {
    const extra = packed.filter((p) => !/^(dist\/.+|README\.md|LICENSE|package\.json)$/.test(p));
    expect(extra).toEqual([]);
  });
});

describe('installed without the optional @playwright/test peer', () => {
  it('./config-surface imports and works', () => {
    const r = node(
      "const m = await import('@dawn-studio/test-kit/config-surface');" +
        'console.log(typeof m.checkConfigSurface, Object.isFrozen(m.DEFAULT_CONFIG_SURFACE_OPTIONS));',
    );
    expect(r.stderr).toBe('');
    expect(r.stdout.trim()).toBe('function true');
  });

  it('the root entry does need the peer, and says which package is missing', () => {
    const r = node("await import('@dawn-studio/test-kit');");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('@playwright/test');
  });

  it('the dawn-config-surface bin has a node shebang and runs', () => {
    const bin = join(installed, pkg.bin['dawn-config-surface']!);
    expect(readFileSync(bin, 'utf8').split('\n')[0]).toBe('#!/usr/bin/env node');
    const r = spawnSync(process.execPath, [bin, join(app, 'absent')], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('config-surface:');
    expect(r.stdout).toContain('FAIL');
  });
});
