import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Coverage gap pass (2026-12-22): the WIRING of the gates. The suites prove each
// check can fail; nothing proved CI still runs the suites, that the floor job
// tests the real floor, or that the consumer register gets its inputs. Before
// this file, deleting `npm test` from ci.yml left every local suite green.
// (Workflows only parsed by GitHub, so `run:` text is taken out and executed.)

const repo = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(join(repo, path), 'utf8');
const workflow = (name: string) => read(`.github/workflows/${name}`);

/** Every step of every job, comments stripped; `run` is the dedented script. */
function steps(yaml: string): { text: string; run: string | null }[] {
  return yaml
    .split(/^      - /m)
    .slice(1)
    .map((raw) => {
      // a chunk also holds what follows the job's last step: stop at a shallower line
      const lines = raw.split('\n');
      const end = lines.findIndex((l, i) => i > 0 && l.trim() !== '' && !l.startsWith('        '));
      const text = (end === -1 ? lines : lines.slice(0, end)).join('\n');
      const block = /^(?: {8})?run: \|\n([\s\S]*)/m.exec(text);
      const line = /^(?: {8})?run: (?!\|)(.*)$/m.exec(text);
      const run = block ? block[1]!.replace(/^ {10}/gm, '') : line ? line[1]!.replace(/\s+#.*$/, '') : null;
      return { text, run: run?.trim() ?? null };
    });
}
const commands = (name: string) => steps(workflow(name)).flatMap((s) => (s.run ? [s.run] : []));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'workflows-test-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Run a step's script like a Linux runner does with no `shell:` set. */
function bash(script: string, env: Record<string, string> = {}) {
  expect(script, 'an unsubstituted ${{ }} expression').not.toContain('${{');
  const file = join(dir, 'step.sh');
  writeFileSync(file, script);
  const clean = { ...process.env };
  for (const k of ['CONSUMERS_TOKEN', 'GITHUB_TOKEN', 'GITHUB_STEP_SUMMARY']) delete clean[k];
  const r = spawnSync('bash', ['-e', file], { cwd: repo, encoding: 'utf8', env: { ...clean, ...env } });
  return { code: r.status, out: r.stdout + r.stderr };
}

describe('CI runs every suite', () => {
  it.each([
    ['ci.yml', 'npm run check:dist'],
    ['ci.yml', 'npm test'],
    ['ci.yml', 'node dist/config-surface-cli.js .'],
    ['ci.yml', 'npm run test:e2e'],
    ['ci.yml', 'python -W error::ResourceWarning -m unittest -v landing/test_check_site.py'],
    ['deploy-gate-selftest.yml', 'python3 --version && python3 -m unittest discover -s deploy-gate -v'],
  ])('%s runs `%s`', (file, command) => {
    expect(commands(file)).toContain(command);
  });

  it('checks the committed dist/ before anything could rebuild it', () => {
    const unitJob = commands('ci.yml').slice(0, commands('ci.yml').indexOf('npm test'));
    expect(unitJob).toContain('npm run check:dist');
    expect(unitJob).not.toContain('npm run build');
  });

  it('builds before the e2e self-test, which imports dist/', () => {
    const all = commands('ci.yml');
    expect(all.indexOf('npm run build')).toBeGreaterThan(-1);
    expect(all.indexOf('npm run build')).toBeLessThan(all.indexOf('npm run test:e2e'));
  });

  it.each(['ci.yml', 'deploy-gate-selftest.yml'])('%s runs on push, on PRs and weekly', (file) => {
    const on = /^on:\n([\s\S]*?)^\S/m.exec(workflow(file))![1]!;
    expect(on).toMatch(/^ {2}push:/m);
    expect(on).toMatch(/^ {2}pull_request:/m);
    expect(on).toMatch(/^ {4}- cron: '\d+ \d+ \* \* \d'/m);
  });

  it.each(['ci.yml', 'consumers.yml', 'deploy-gate.yml', 'deploy-gate-selftest.yml', 'fleet-leak-probe.yml'])(
    '%s swallows no failure with continue-on-error or `|| true`',
    (file) => {
      expect(workflow(file)).not.toMatch(/continue-on-error:\s*true|\|\|\s*(true|:|exit 0)\b/);
    },
  );
});

describe('ci.yml — @playwright/test version of the e2e job', () => {
  /** Run the real install step with npm / npx replaced by recorders. */
  function installed(matrix: string): string {
    const step = steps(workflow('ci.yml')).find((s) => s.text.startsWith('name: install @playwright/test'))!;
    const bin = join(dir, 'bin');
    const log = join(dir, 'npm.log');
    mkdirSync(bin);
    writeFileSync(join(bin, 'npm'), `#!/bin/sh\necho "$@" >> "${log}"\n`);
    writeFileSync(join(bin, 'npx'), '#!/bin/sh\necho "Version stub"\n');
    chmodSync(join(bin, 'npm'), 0o755);
    chmodSync(join(bin, 'npx'), 0o755);
    const r = bash(step.run!.replaceAll('${{ matrix.playwright }}', matrix), {
      PATH: `${bin}:${process.env.PATH}`,
      GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
    });
    expect(r.code, r.out).toBe(0);
    return readFileSync(log, 'utf8').trim();
  }

  it('floor installs exactly the lowest version peerDependencies admits', () => {
    const range = (JSON.parse(read('package.json')) as { peerDependencies: Record<string, string> })
      .peerDependencies['@playwright/test']!;
    const version = /\d+\.\d+\.\d+/.exec(range)![0];
    expect(installed('floor')).toBe(`i --no-save @playwright/test@${version}`);
  });

  it('latest installs the latest release', () => {
    expect(installed('latest')).toBe('i --no-save @playwright/test@latest');
  });

  it('the matrix covers both ends', () => {
    expect(workflow('ci.yml')).toMatch(/- playwright: floor$/m);
    expect(workflow('ci.yml')).toMatch(/- playwright: latest$/m);
  });
});

describe('consumers.yml — the register step', () => {
  const PKG = '@dawn-studio/analytics';
  const OWNER = 'hectorchanht'; // the script's default: the workflow passes no --owner
  const underlyingExpr = `\${{ inputs.underlying && format('--underlying "{0}"', inputs.underlying) || '' }}`;

  function register(range: string, underlying: string) {
    const step = steps(workflow('consumers.yml')).find((s) => s.run?.includes('consumers.mjs'))!;
    expect(step.run).toContain(underlyingExpr);
    const script = step.run!
      .replaceAll('${{ inputs.package }}', PKG)
      .replace(underlyingExpr, underlying && `--underlying "${underlying}"`);
    const routes = {
      [`https://registry.npmjs.org/${PKG}/latest`]: { json: { version: '2.0.0' } },
      [`https://api.github.com/users/${OWNER}/repos?type=owner&per_page=100&page=1`]: {
        json: ['adopter', 'direct'].map((name) => ({ name, default_branch: 'main', fork: false, archived: false })),
      },
      [`https://raw.githubusercontent.com/${OWNER}/adopter/main/package.json`]: {
        json: { dependencies: { [PKG]: range } },
      },
      [`https://raw.githubusercontent.com/${OWNER}/direct/main/package.json`]: {
        json: { dependencies: { 'posthog-js': '^1' } },
      },
    };
    writeFileSync(join(dir, 'routes.json'), JSON.stringify({ routes }));
    return bash(script, {
      FAKE_FETCH: join(dir, 'routes.json'),
      NODE_OPTIONS: `--import ${join(repo, 'test/fixtures/fake-fetch.mjs')}`,
    });
  }

  it('is red when the package named by the caller has a drifted adopter', () => {
    const r = register('^1.0.0', '');
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain(`adopter pins ${PKG}@^1.0.0`);
  });

  it('is green without drift, and forwards `underlying`', () => {
    const r = register('^2.0.0', 'posthog-js');
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain(`direct uses posthog-js directly instead of ${PKG}`);
  });

  it('gets the private-repo token, and ci.yml passes it on', () => {
    expect(workflow('consumers.yml')).toContain('CONSUMERS_TOKEN: ${{ secrets.CONSUMERS_TOKEN }}');
    const job = workflow('ci.yml').split(/^ {2}consumers:\n/m)[1]!;
    expect(job).toContain('uses: ./.github/workflows/consumers.yml');
    expect(job).toContain('secrets: inherit');
  });
});

describe('npm publish gate (prepublishOnly)', () => {
  const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
  const chain = scripts.prepublishOnly!.split(' && ');

  it('checks dist/, builds, runs all tests, then the config-surface guard, in that order', () => {
    expect(chain).toEqual([
      'npm run check:dist',
      'npm run build',
      'npm run test:all',
      'node dist/config-surface-cli.js .',
    ]);
  });

  it('test:all is unit + e2e', () => {
    expect(scripts['test:all']!.split(' && ')).toEqual(['npm test', 'npm run test:e2e']);
  });

  it('every script file it calls exists', () => {
    expect(existsSync(join(repo, scripts['check:dist']!.replace(/^node /, '')))).toBe(true);
  });
});
