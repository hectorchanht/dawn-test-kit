import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import {
  checkConfigSurface,
  collectDtsExports,
  DEFAULT_CONFIG_SURFACE_OPTIONS,
  evaluateConfigSurface,
} from '../src/config-surface.js';

const GOOD_README = '# lib\n\n## Options\n\n| key | default |\n|---|---|\n| `rate` | 1 |\n| `pitch` | 1 |\n';
const good = () => ({
  pkg: { name: 'x' },
  typeExports: ['speak', 'SpeakOptions'],
  runtime: { speak: () => {}, DEFAULT_SPEAK_OPTIONS: { rate: 1, pitch: 1 } } as Record<string, unknown>,
  readme: GOOD_README,
});

describe('evaluateConfigSurface (pure)', () => {
  it('passes a lib with an options type, a defaults object and a documented README', () => {
    const r = evaluateConfigSurface(good());
    expect(r.ok).toBe(true);
    expect(r.optionsTypes).toEqual(['SpeakOptions']);
    expect(r.defaults).toEqual(['DEFAULT_SPEAK_OPTIONS']);
  });

  it('fails with no exported options type', () => {
    const r = evaluateConfigSurface({ ...good(), typeExports: ['speak'] });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toMatch(/no exported options type/);
  });

  it('does not count a function like createConfig as an options type', () => {
    const r = evaluateConfigSurface({ ...good(), typeExports: ['createConfig', 'defineSettings'] });
    expect(r.ok).toBe(false);
    expect(r.optionsTypes).toEqual([]);
  });

  it('fails with no exported option-defaults object (arrays, primitives and data tables do not count)', () => {
    const r = evaluateConfigSurface({
      ...good(),
      runtime: { speak: () => {}, DEFAULT_LANGS: ['en'], DEFAULT_RATE: 1, DEFAULT_LANG_NAMES: { 'zh-HK': '粵' } },
    });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toMatch(/no exported option-defaults object/);
  });

  it('never counts the ESM `default` export as defaults', () => {
    const r = evaluateConfigSurface({ ...good(), runtime: { default: { principle: 'x' } } });
    expect(r.defaults).toEqual([]);
    expect(r.problems.join()).toMatch(/no exported option-defaults object/);
    const ok = evaluateConfigSurface({ ...good(), runtime: { defaultOptions: { rate: 1, pitch: 1 } } });
    expect(ok.ok).toBe(true);
  });

  it('does not demand README docs for data-table defaults next to option defaults', () => {
    const r = evaluateConfigSurface({ ...good(), runtime: { ...good().runtime, DEFAULT_LANG_NAMES: { 'zh-HK': '粵', 'ja-JP': '日' } } });
    expect(r.ok).toBe(true);
    expect(r.defaults).toEqual(['DEFAULT_LANG_NAMES', 'DEFAULT_SPEAK_OPTIONS']);
  });

  it('fails when the README has no Options heading', () => {
    const r = evaluateConfigSurface({ ...good(), readme: '# lib\n\n`rate` `pitch`\n' });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toMatch(/no Options/);
  });

  it('fails naming each defaults key the README does not document', () => {
    const r = evaluateConfigSurface({ ...good(), runtime: { DEFAULT_SPEAK_OPTIONS: { rate: 1, pitch: 1, volume: 1 } } });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain('`volume`');
    expect(r.problems.join()).not.toContain('`rate`');
  });

  it('accepts an explicit opt-out with a reason, rejects a bare or short one', () => {
    const optOut = (v: string) => evaluateConfigSurface({ ...good(), typeExports: [], runtime: {}, pkg: { dawn: { configSurface: v } } });
    expect(optOut('none — CSS tokens only, configured by custom properties').ok).toBe(true);
    expect(optOut('none').ok).toBe(false);
    expect(optOut('none — n/a').ok).toBe(false);
    expect(optOut('skip it please').ok).toBe(false);
  });

  it('exports frozen defaults whose keys are the options', () => {
    expect(Object.isFrozen(DEFAULT_CONFIG_SURFACE_OPTIONS)).toBe(true);
    expect(evaluateConfigSurface(good(), { requireReadmeKeys: false, optOutMinReason: 3 }).ok).toBe(true);
  });
});

describe('checkConfigSurface on built package dirs', () => {
  const root = mkdtempSync(join(tmpdir(), 'config-surface-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const fixture = (name: string, files: Record<string, string>) => {
    const dir = join(root, name);
    for (const [p, body] of Object.entries(files)) {
      mkdirSync(join(dir, p, '..'), { recursive: true });
      writeFileSync(join(dir, p), body);
    }
    return dir;
  };
  const pkg = JSON.stringify({ name: 'fx', type: 'module', exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } } });

  const goodDir = fixture('good', {
    'package.json': pkg,
    'README.md': GOOD_README,
    'dist/index.js': "export const DEFAULT_SPEAK_OPTIONS = Object.freeze({ rate: 1, pitch: 1 });\nexport function speak() {}\n",
    'dist/index.d.ts': "export { speak, DEFAULT_SPEAK_OPTIONS, type SpeakOptions } from './speak.js';\n",
    'dist/speak.d.ts': 'export interface SpeakOptions { rate?: number; pitch?: number }\nexport declare const DEFAULT_SPEAK_OPTIONS: { rate: number; pitch: number };\nexport declare function speak(o?: SpeakOptions): void;\n',
  });

  it('passes a good built package, following .d.ts re-exports', async () => {
    const r = await checkConfigSurface(goodDir);
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('follows export * re-exports', () => {
    const dir = fixture('star', {
      'dist/index.d.ts': "export * from './a.js';\nexport * as ns from './b.js';\n",
      'dist/a.d.ts': 'export type AOptions = { x?: number };\n',
      'dist/b.d.ts': 'export declare const y: number;\n',
    });
    expect(collectDtsExports(join(dir, 'dist/index.d.ts')).sort()).toEqual(['AOptions', 'ns']);
  });

  it('fails an unbuilt package (no dist) instead of passing silently', async () => {
    const dir = fixture('unbuilt', { 'package.json': pkg, 'README.md': GOOD_README });
    const r = await checkConfigSurface(dir);
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toMatch(/build first/);
  });

  it('CLI exits 0 on a good package and 1 on a seeded-bad one', () => {
    const bad = fixture('bad', {
      'package.json': pkg,
      'README.md': '# fx\n',
      'dist/index.js': 'export const TIMEOUT = 5000;\nexport function speak() {}\n',
      'dist/index.d.ts': 'export declare const TIMEOUT = 5000;\nexport declare function speak(): void;\n',
    });
    // the committed dist/ build (check:dist proves it equals src/)
    const cli = join(__dirname, '..', 'dist', 'config-surface-cli.js');
    const run = (dir: string) => {
      try {
        execFileSync(process.execPath, [cli, dir], { encoding: 'utf8', stdio: 'pipe' });
        return 0;
      } catch (e) {
        return (e as { status: number }).status;
      }
    };
    expect(run(goodDir)).toBe(0);
    expect(run(bad)).toBe(1);
  });
});

// Seam: this package eats its own guard. A new DEFAULT_*_OPTIONS key the
// README does not name turns `npm test` red, not only `prepublishOnly`.
describe('test-kit itself passes dawn-config-surface', () => {
  it('checkConfigSurface(repo root) is OK', async () => {
    const { checkConfigSurface } = await import('../src/config-surface.js');
    const { fileURLToPath } = await import('node:url');
    const root = fileURLToPath(new URL('..', import.meta.url));
    const result = await checkConfigSurface(root);
    expect(result.problems ?? [], JSON.stringify(result)).toEqual([]);
    expect(result.ok).toBe(true);
  });
});
