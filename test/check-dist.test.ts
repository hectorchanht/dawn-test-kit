import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Coverage burn 2026-12-08: scripts/check-dist.mjs is the publish gate
// (prepublishOnly) that keeps the committed dist/ equal to a fresh build of
// src/ — the e2e self-test imports dist/, so a stale dist/ makes it prove old
// code. Each case runs the real script against a throwaway copy of the repo.

const repo = fileURLToPath(new URL('..', import.meta.url));

let sandbox: string;

function runGate(): { code: number; out: string } {
  try {
    const out = execFileSync('node', [join(sandbox, 'scripts/check-dist.mjs')], {
      cwd: sandbox,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: `${err.stdout}${err.stderr}` };
  }
}

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'dawn-check-dist-test-'));
  mkdirSync(join(sandbox, 'scripts'));
  cpSync(join(repo, 'scripts/check-dist.mjs'), join(sandbox, 'scripts/check-dist.mjs'));
  cpSync(join(repo, 'tsconfig.json'), join(sandbox, 'tsconfig.json'));
  cpSync(join(repo, 'package.json'), join(sandbox, 'package.json'));
  cpSync(join(repo, 'dist'), join(sandbox, 'dist'), { recursive: true });
  // Only the src files that dist/ was built from — other sessions may leave
  // untracked work-in-progress files in src/.
  mkdirSync(join(sandbox, 'src'));
  for (const f of readdirSync(join(repo, 'dist')).filter((n) => n.endsWith('.js'))) {
    const ts = f.replace(/\.js$/, '.ts');
    if (existsSync(join(repo, 'src', ts))) cpSync(join(repo, 'src', ts), join(sandbox, 'src', ts));
  }
  symlinkSync(join(repo, 'node_modules'), join(sandbox, 'node_modules'), 'dir');
});

afterEach(() => {
  rmSync(sandbox, { recursive: true, force: true });
});

describe('check:dist gate', { timeout: 60_000 }, () => {
  it('passes when dist/ matches a fresh build, and names the file count', () => {
    const { code, out } = runGate();
    expect(out).toMatch(/check:dist OK — \d+ files/);
    expect(code).toBe(0);
  });

  it('fails on a stale dist file', () => {
    appendFileSync(join(sandbox, 'dist/config.js'), '\n// stale\n');
    const { code, out } = runGate();
    expect(code).toBe(1);
    expect(out).toContain('stale in dist/: config.js');
  });

  it('fails when a built file is missing from dist/', () => {
    unlinkSync(join(sandbox, 'dist/errors.d.ts'));
    const { code, out } = runGate();
    expect(code).toBe(1);
    expect(out).toContain('missing from dist/: errors.d.ts');
  });

  it('fails on an orphan dist file no src/ file builds', () => {
    writeFileSync(join(sandbox, 'dist/leftover.js'), 'export {};\n');
    const { code, out } = runGate();
    expect(code).toBe(1);
    expect(out).toContain('not built from src/ (orphan): leftover.js');
  });

  it('fails when a new src/ file was never built into dist/', () => {
    writeFileSync(join(sandbox, 'src/extra.ts'), 'export const extra = 1;\n');
    const { code, out } = runGate();
    expect(code).toBe(1);
    expect(out).toContain('missing from dist/: extra.js');
    expect(out).toContain('missing from dist/: extra.d.ts');
  });

  it('ignores source maps (dist/*.map is gitignored)', () => {
    writeFileSync(join(sandbox, 'dist/config.js.map'), '{}');
    expect(runGate().code).toBe(0);
  });

  it('fails when tsc itself fails', () => {
    writeFileSync(join(sandbox, 'src/broken.ts'), 'export const x: number = "nope";\n');
    expect(runGate().code).not.toBe(0);
  });
});
