import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  checkConfigSurface,
  collectDtsExports,
  evaluateConfigSurface,
  formatConfigSurface,
  packageEntries,
} from '../src/config-surface.js';

// Coverage burn 2026-12-21: the parts of the CONFIG-SURFACE release guard that
// config-surface.test.ts never reaches — entry resolution, the CLI over several
// packages, and the report text.
//
// `it.fails` = a KNOWN BUG, pinned. The body states the correct behaviour;
// when the bug is fixed vitest turns it red — then drop `.fails`.

const root = mkdtempSync(join(tmpdir(), 'config-surface-edges-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function fixture(name: string, files: Record<string, string>): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(join(dir, p, '..'), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  return dir;
}

const GOOD = {
  'package.json': JSON.stringify({ name: 'fx-good', type: 'module', types: './i.d.ts', main: './i.js' }),
  'README.md': '# fx\n\n## Options\n\n`rate`\n',
  'i.js': 'export const DEFAULT_A_OPTIONS = { rate: 1 };\n',
  'i.d.ts': 'export interface AOptions { rate?: number }\n',
};

describe('packageEntries', () => {
  const at = (pkg: Record<string, unknown>) => packageEntries('/p', pkg);

  it('reads the "." conditions, a root conditions object and the runtime of a bare string export', () => {
    expect(at({ exports: { '.': { types: './a.d.ts', default: './a.js' } } })).toEqual({ types: '/p/a.d.ts', runtime: '/p/a.js' });
    expect(at({ exports: './a.js', types: './a.d.ts' }).runtime).toBe('/p/a.js');
    expect(at({ exports: { types: './a.d.ts', import: './a.js' } })).toEqual({ types: '/p/a.d.ts', runtime: '/p/a.js' });
  });

  it('falls back to typings / module / main', () => {
    expect(at({ typings: './t.d.ts', main: './m.cjs' })).toEqual({ types: '/p/t.d.ts', runtime: '/p/m.cjs' });
    expect(at({ module: './m.mjs', main: './m.cjs' }).runtime).toBe('/p/m.mjs');
    expect(at({})).toEqual({ types: undefined, runtime: undefined });
  });

  it('takes the ESM runtime of a nested dual package', () => {
    expect(at({ exports: { '.': { require: './a.cjs', import: { default: './a.mjs' } } } }).runtime).toBe('/p/a.mjs');
  });

  // BUG: a bare string `exports` is returned for every condition, so the runtime
  // .js file is parsed as the type entry and the package's `types` is ignored.
  it.fails('a bare string export does not stand in for the type entry', () => {
    expect(at({ exports: './a.js', types: './a.d.ts' }).types).toBe('/p/a.d.ts');
  });

  // BUG: `types` is looked up only at the top level of the "." entry, so the
  // standard dual ESM/CJS shape reports "type entry not found" and cannot ship.
  it.fails('finds types nested under the import condition', () => {
    const pkg = {
      exports: { '.': { import: { types: './a.d.ts', default: './a.js' }, require: { types: './a.d.cts', default: './a.cjs' } } },
    };
    expect(at(pkg).types).toBe('/p/a.d.ts');
  });
});

describe('collectDtsExports', () => {
  it('uses the public name of an alias and survives circular re-exports', () => {
    const dir = fixture('cycle', {
      'a.d.ts': "export { inner as speak, type Raw as SpeakOptions } from './x.js';\nexport * from './b.js';\nexport * from 'some-package';\n",
      'b.d.ts': "export * from './a.js';\nexport declare abstract class Voice {}\n",
    });
    expect(collectDtsExports(join(dir, 'a.d.ts')).sort()).toEqual(['SpeakOptions', 'Voice', 'speak']);
  });

  it('resolves .mjs specifiers and directory index files', () => {
    const dir = fixture('resolve', {
      'i.d.ts': "export * from './m.mjs';\nexport * from './sub';\nexport * from './absent.js';\n",
      'm.d.mts': 'export type MOptions = {};\n',
      'sub/index.d.ts': 'export type SubOptions = {};\n',
    });
    expect(collectDtsExports(join(dir, 'i.d.ts')).sort()).toEqual(['MOptions', 'SubOptions']);
  });

  // BUG: the export-list regex also matches inside comments, so a JSDoc example
  // satisfies the "exports an options type" rule and the guard wrongly passes.
  it.fails('ignores exports that only appear in a doc comment', () => {
    const dir = fixture('comment', {
      'i.d.ts': "/**\n * @example\n * export type { SpeakOptions } from './x.js';\n */\nexport declare function speak(): void;\n",
    });
    expect(collectDtsExports(join(dir, 'i.d.ts'))).toEqual(['speak']);
  });
});

describe('evaluateConfigSurface edges', () => {
  const input = { pkg: {}, typeExports: ['AOptions'], runtime: { DEFAULT_A_OPTIONS: { rate: 1 } }, readme: '# Options\n' };

  it('a missing README is its own failure', () => {
    expect(evaluateConfigSurface({ ...input, readme: '' }).problems).toEqual(['no README.md in the package']);
  });

  // BUG: options are spread over the defaults, so an explicit `undefined`
  // (options forwarded from a caller) switches the README key check off.
  it.fails('an undefined option means the default, not "off"', () => {
    expect(evaluateConfigSurface(input).ok).toBe(false);
    expect(evaluateConfigSurface(input, { requireReadmeKeys: undefined }).ok).toBe(false);
  });
});

describe('checkConfigSurface', () => {
  it('a runtime entry that throws on import is reported, not passed or thrown', async () => {
    const dir = fixture('throws', { ...GOOD, 'i.js': "throw new Error('kaput');\n" });
    const r = await checkConfigSurface(dir);
    expect(r.ok).toBe(false);
    expect(r.problems.join('\n')).toContain('runtime entry failed to import: kaput');
  });

  it('a reasoned opt-out passes without a build', async () => {
    const dir = fixture('optout', {
      'package.json': JSON.stringify({ name: 'css', dawn: { configSurface: 'none — CSS tokens only, nothing to set' } }),
    });
    const r = await checkConfigSurface(dir);
    expect(r).toMatchObject({ ok: true, optOut: 'CSS tokens only, nothing to set' });
    expect(formatConfigSurface('css', r)).toBe('config-surface: css OPT-OUT — CSS tokens only, nothing to set');
  });
});

describe('dawn-config-surface CLI', () => {
  // the committed dist/ build (check:dist proves it equals src/)
  const cli = fileURLToPath(new URL('../dist/config-surface-cli.js', import.meta.url));
  const run = (args: string[], cwd = root) => {
    const r = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
    return { code: r.status, out: r.stdout };
  };

  it('checks the current directory when given no argument', () => {
    const r = run([], fixture('good', GOOD));
    expect(r.out).toContain('config-surface: fx-good OK — options types [AOptions], defaults [DEFAULT_A_OPTIONS]');
    expect(r.code).toBe(0);
  });

  it('one bad package fails the run, and later packages are still checked', () => {
    const good = fixture('good', GOOD);
    const broken = fixture('broken', { 'package.json': '{not json' });
    const r = run([join(root, 'does-not-exist'), broken, good]);
    expect(r.code).toBe(1);
    expect(r.out.match(/ FAIL$/gm)).toHaveLength(2);
    expect(r.out).toContain('fx-good OK');
  });
});
