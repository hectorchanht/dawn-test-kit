import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Coverage burn 2026-12-14: scripts/consumers.mjs is the fleet consumer
// register behind .github/workflows/consumers.yml — every shared
// @dawn-studio package calls it, and its exit code (1 = version drift) turns
// that CI job red. It had no test. Each case runs the real script in a child
// process with global fetch replaced by a canned URL table
// (test/fixtures/fake-fetch.mjs), so nothing touches the network.
//
// `it.fails` = a KNOWN BUG, pinned. The body states the correct behaviour;
// when the bug is fixed the test starts passing and vitest flags it, so flip
// it to `it`.

const repo = fileURLToPath(new URL('..', import.meta.url));
const script = join(repo, 'scripts/consumers.mjs');
const preload = join(repo, 'test/fixtures/fake-fetch.mjs');

const OWNER = 'acme';
const PKG = '@dawn-studio/analytics';
const API = 'https://api.github.com';
const RAW = `https://raw.githubusercontent.com/${OWNER}`;

type Route = { status?: number; json?: unknown; text?: string };
type Repo = { name: string; default_branch?: string; fork?: boolean; archived?: boolean };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'consumers-test-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function repoList(repos: Repo[]) {
  return repos.map((r) => ({ default_branch: 'main', fork: false, archived: false, ...r }));
}

/** Routes for a public (no token) run: registry latest + one repo page. */
function baseRoutes(latest: string | null, repos: Repo[]): Record<string, Route> {
  return {
    [`https://registry.npmjs.org/${PKG}/latest`]:
      latest === null ? { status: 404, json: { error: 'Not found' } } : { json: { version: latest } },
    [`${API}/users/${OWNER}/repos?type=owner&per_page=100&page=1`]: { json: repoList(repos) },
  };
}

const pkgJson = (body: unknown): Route => ({ text: JSON.stringify(body) });

function run(
  routes: Record<string, Route>,
  args: string[] = ['--package', PKG, '--owner', OWNER],
  env: Record<string, string> = {},
): { code: number | null; out: string; err: string; calls: { url: string; headers: Record<string, string> }[] } {
  const routesFile = join(dir, 'routes.json');
  const logFile = join(dir, 'fetch.log');
  writeFileSync(routesFile, JSON.stringify({ routes }));
  const clean = { ...process.env };
  delete clean.CONSUMERS_TOKEN;
  delete clean.GITHUB_TOKEN;
  delete clean.GITHUB_STEP_SUMMARY;
  const res = spawnSync('node', ['--import', preload, script, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...clean, FAKE_FETCH: routesFile, FAKE_FETCH_LOG: logFile, ...env },
  });
  const calls = existsSync(logFile)
    ? readFileSync(logFile, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];
  return { code: res.status, out: res.stdout, err: res.stderr, calls };
}

describe('consumers.mjs — arguments', () => {
  it('exits 2 with usage when --package is missing', () => {
    const r = run({}, ['--owner', OWNER]);
    expect(r.code).toBe(2);
    expect(r.err).toContain('usage: consumers.mjs --package');
    expect(r.calls).toEqual([]);
  });
});

describe('consumers.mjs — version drift gate', () => {
  it('exits 0 when every adopter range admits the latest version', () => {
    const r = run({
      ...baseRoutes('1.4.2', [{ name: 'app-a' }]),
      [`${RAW}/app-a/main/package.json`]: pkgJson({ name: 'app-a', dependencies: { [PKG]: '^1.2.0' } }),
    });
    expect(r.code).toBe(0);
    expect(r.out).toContain(`## Consumers of \`${PKG}\` (latest published: 1.4.2)`);
    expect(r.out).toContain('### Adopted (1)');
    expect(r.out).toContain('| app-a | `^1.2.0` | ✅ |');
    expect(r.out).not.toContain('::error');
  });

  it('exits 1 and emits a ::error annotation when a range excludes latest', () => {
    const r = run({
      ...baseRoutes('2.0.0', [{ name: 'app-a' }, { name: 'app-b' }]),
      [`${RAW}/app-a/main/package.json`]: pkgJson({ dependencies: { [PKG]: '^1.0.0' } }),
      [`${RAW}/app-b/main/package.json`]: pkgJson({ dependencies: { [PKG]: '^2.0.0' } }),
    });
    expect(r.code).toBe(1);
    expect(r.out).toContain('| app-a | `^1.0.0` | ❌ DRIFT |');
    expect(r.out).toContain('| app-b | `^2.0.0` | ✅ |');
    expect(r.out).toContain(
      `::error title=version drift::app-a pins ${PKG}@^1.0.0, which excludes latest 2.0.0`,
    );
    expect(r.out).not.toContain('app-b pins');
  });

  it('reads devDependencies and peerDependencies too', () => {
    const r = run({
      ...baseRoutes('1.0.0', [{ name: 'dev' }, { name: 'peer' }]),
      [`${RAW}/dev/main/package.json`]: pkgJson({ devDependencies: { [PKG]: '~0.9.0' } }),
      [`${RAW}/peer/main/package.json`]: pkgJson({ peerDependencies: { [PKG]: '>=1' } }),
    });
    expect(r.code).toBe(1);
    expect(r.out).toContain('| dev | `~0.9.0` | ❌ DRIFT |');
    expect(r.out).toContain('| peer | `>=1` | ✅ |');
  });

  it('treats *, latest and file:/link:/workspace: ranges as admitting latest', () => {
    const r = run({
      ...baseRoutes('3.1.0', [
        { name: 'star' },
        { name: 'tag' },
        { name: 'file' },
        { name: 'link' },
        { name: 'ws' },
      ]),
      [`${RAW}/star/main/package.json`]: pkgJson({ dependencies: { [PKG]: '*' } }),
      [`${RAW}/tag/main/package.json`]: pkgJson({ dependencies: { [PKG]: 'latest' } }),
      [`${RAW}/file/main/package.json`]: pkgJson({ dependencies: { [PKG]: 'file:../analytics' } }),
      [`${RAW}/link/main/package.json`]: pkgJson({ dependencies: { [PKG]: 'link:../analytics' } }),
      [`${RAW}/ws/main/package.json`]: pkgJson({ dependencies: { [PKG]: 'workspace:*' } }),
    });
    expect(r.code).toBe(0);
    expect(r.out).toContain('| star | `*` | ✅ |');
    expect(r.out).toContain('| tag | `latest` | ✅ |');
    expect(r.out).toContain('| file | `file:../analytics` | ✅ (local link) |');
    expect(r.out).toContain('| link | `link:../analytics` | ✅ (local link) |');
    expect(r.out).toContain('| ws | `workspace:*` | ✅ (local link) |');
  });

  it('says "None yet" with no adopters and exits 0', () => {
    const r = run({
      ...baseRoutes('1.0.0', [{ name: 'app' }]),
      [`${RAW}/app/main/package.json`]: pkgJson({ dependencies: { react: '^19.0.0' } }),
    });
    expect(r.code).toBe(0);
    expect(r.out).toContain('### Adopted (0)');
    expect(r.out).toContain('_None yet._');
  });

  // BUG 7: when the registry has no `latest` (package not published yet, or a
  // registry 404/outage), `latest` is undefined and semver.satisfies(undefined,
  // range) is false — so EVERY adopter is reported as "❌ DRIFT … excludes
  // latest undefined" and the job exits 1 for a reason that is not drift.
  // Correct: fail with a message naming the registry lookup, not blame apps.
  it.fails('BUG: an unpublished package does not report every adopter as drift', () => {
    const r = run({
      ...baseRoutes(null, [{ name: 'app-a' }]),
      [`${RAW}/app-a/main/package.json`]: pkgJson({ dependencies: { [PKG]: '^1.0.0' } }),
    });
    expect(r.out).not.toContain('DRIFT');
    expect(r.out).not.toContain('latest undefined');
  });
});

describe('consumers.mjs — not adopted (--underlying)', () => {
  it('lists repos that use the underlying library directly, with a ::warning, without failing', () => {
    const r = run(
      {
        ...baseRoutes('1.0.0', [{ name: 'hand-rolled' }, { name: 'adopter' }, { name: 'neither' }]),
        [`${RAW}/hand-rolled/main/package.json`]: pkgJson({ dependencies: { 'posthog-js': '^1.100.0' } }),
        [`${RAW}/adopter/main/package.json`]: pkgJson({
          dependencies: { [PKG]: '^1.0.0', 'posthog-js': '^1.100.0' },
        }),
        [`${RAW}/neither/main/package.json`]: pkgJson({ dependencies: {} }),
      },
      ['--package', PKG, '--owner', OWNER, '--underlying', 'posthog-js'],
    );
    expect(r.code).toBe(0);
    expect(r.out).toContain(`### Uses \`posthog-js\` directly, not \`${PKG}\` (1)`);
    expect(r.out).toContain('| hand-rolled | `^1.100.0` |');
    // an adopter that also lists the underlying lib is adopted, not "not adopted"
    expect(r.out).not.toContain('| adopter | `^1.100.0` |');
    expect(r.out).toContain(
      `::warning title=not adopted::hand-rolled uses posthog-js directly instead of ${PKG}`,
    );
    expect(r.out).not.toContain('neither');
  });

  it('omits the not-adopted section entirely without --underlying', () => {
    const r = run({
      ...baseRoutes('1.0.0', [{ name: 'hand-rolled' }]),
      [`${RAW}/hand-rolled/main/package.json`]: pkgJson({ dependencies: { 'posthog-js': '^1.0.0' } }),
    });
    expect(r.out).not.toContain('directly');
    expect(r.out).not.toContain('::warning');
  });

  it('prints "None." when --underlying is given but nobody uses it directly', () => {
    const r = run({ ...baseRoutes('1.0.0', []) }, ['--package', PKG, '--owner', OWNER, '--underlying', 'posthog-js']);
    expect(r.out).toContain('(0)');
    expect(r.out).toContain('_None._');
  });
});

describe('consumers.mjs — which repos and package.json files are read', () => {
  it('skips forks, archived repos, the package own repo and its own package.json', () => {
    const r = run({
      ...baseRoutes('2.0.0', [
        { name: 'forked', fork: true },
        { name: 'old', archived: true },
        { name: 'dawn-analytics' }, // the package's own repo (self)
        { name: 'fixture-repo' },
      ]),
      [`${RAW}/forked/main/package.json`]: pkgJson({ dependencies: { [PKG]: '^1.0.0' } }),
      [`${RAW}/old/main/package.json`]: pkgJson({ dependencies: { [PKG]: '^1.0.0' } }),
      [`${RAW}/dawn-analytics/main/package.json`]: pkgJson({ name: PKG, dependencies: { [PKG]: '^1.0.0' } }),
      [`${RAW}/fixture-repo/main/package.json`]: pkgJson({ name: PKG, devDependencies: { [PKG]: '^0.1.0' } }),
    });
    expect(r.code).toBe(0);
    expect(r.out).toContain('### Adopted (0)');
    const fetched = r.calls.map((c) => c.url);
    expect(fetched.some((u) => u.includes('/forked/'))).toBe(false);
    expect(fetched.some((u) => u.includes('/old/'))).toBe(false);
    expect(fetched.some((u) => u.includes('/dawn-analytics/'))).toBe(false);
  });

  it('uses each repo default branch, and survives a repo with no or invalid package.json', () => {
    const r = run({
      ...baseRoutes('1.0.0', [
        { name: 'trunk-app', default_branch: 'trunk' },
        { name: 'go-service' }, // no package.json → 404
        { name: 'broken' },
      ]),
      [`${RAW}/trunk-app/trunk/package.json`]: pkgJson({ dependencies: { [PKG]: '^1.0.0' } }),
      [`${RAW}/broken/main/package.json`]: { text: '{ not json' },
    });
    expect(r.code).toBe(0);
    expect(r.out).toContain('| trunk-app | `^1.0.0` | ✅ |');
    expect(r.out).toContain('### Adopted (1)');
  });

  it('walks every package.json of a workspaces monorepo, skipping node_modules', () => {
    const r = run({
      ...baseRoutes('2.0.0', [{ name: 'mono' }]),
      [`${RAW}/mono/main/package.json`]: pkgJson({ name: 'mono', workspaces: ['apps/*'] }),
      [`${API}/repos/${OWNER}/mono/git/trees/main?recursive=1`]: {
        json: {
          tree: [
            { path: 'package.json' },
            { path: 'apps/web/package.json' },
            { path: 'apps/admin/package.json' },
            { path: 'apps/web/node_modules/x/package.json' },
            { path: 'apps/web/README.md' },
          ],
        },
      },
      [`${RAW}/mono/main/apps/web/package.json`]: pkgJson({ dependencies: { [PKG]: '^2.0.0' } }),
      [`${RAW}/mono/main/apps/admin/package.json`]: pkgJson({ dependencies: { [PKG]: '^1.5.0' } }),
      [`${RAW}/mono/main/apps/web/node_modules/x/package.json`]: pkgJson({
        dependencies: { [PKG]: '^0.0.1' },
      }),
    });
    expect(r.code).toBe(1);
    expect(r.out).toContain('| mono/apps/web | `^2.0.0` | ✅ |');
    expect(r.out).toContain('| mono/apps/admin | `^1.5.0` | ❌ DRIFT |');
    expect(r.out).toContain('### Adopted (2)');
    expect(r.calls.some((c) => c.url.includes('node_modules'))).toBe(false);
  });

  it('detects a pnpm monorepo by pnpm-workspace.yaml even without a root workspaces field', () => {
    const r = run({
      ...baseRoutes('1.0.0', [{ name: 'pnpm-mono' }]),
      [`${RAW}/pnpm-mono/main/package.json`]: pkgJson({ name: 'root' }),
      [`${RAW}/pnpm-mono/main/pnpm-workspace.yaml`]: { text: "packages:\n  - 'packages/*'\n" },
      [`${API}/repos/${OWNER}/pnpm-mono/git/trees/main?recursive=1`]: {
        json: { tree: [{ path: 'packages/ui/package.json' }] },
      },
      [`${RAW}/pnpm-mono/main/packages/ui/package.json`]: pkgJson({ dependencies: { [PKG]: '^1.0.0' } }),
    });
    expect(r.code).toBe(0);
    expect(r.out).toContain('| pnpm-mono/packages/ui | `^1.0.0` | ✅ |');
  });

  it('pages through the repo list until a page has fewer than 100 repos', () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ name: `r${i}` }));
    const r = run({
      ...baseRoutes('1.0.0', page1),
      [`${API}/users/${OWNER}/repos?type=owner&per_page=100&page=2`]: { json: repoList([{ name: 'late' }]) },
      [`${RAW}/late/main/package.json`]: pkgJson({ dependencies: { [PKG]: '^0.5.0' } }),
    });
    expect(r.code).toBe(1);
    expect(r.out).toContain('| late | `^0.5.0` | ❌ DRIFT |');
    expect(r.calls.some((c) => c.url.endsWith('page=3'))).toBe(false);
  });

  it('fails loudly (non-zero) when the GitHub API errors, instead of reporting an empty register', () => {
    const r = run({
      [`https://registry.npmjs.org/${PKG}/latest`]: { json: { version: '1.0.0' } },
      [`${API}/users/${OWNER}/repos?type=owner&per_page=100&page=1`]: { status: 403, text: 'rate limited' },
    });
    expect(r.code).not.toBe(0);
    expect(r.err).toContain('403');
    expect(r.out).not.toContain('### Adopted');
  });
});

// Coverage gap pass 2026-12-22: a register that silently drops a repo is green
// while that repo drifts. BUG 8: raw() turns ANY non-2xx answer (429, 5xx, a
// revoked token's 401) into "no package.json". BUG 9: GitHub caps the recursive
// tree listing and says so with `truncated: true`; the script never reads it.
describe('consumers.mjs — incomplete reads', () => {
  it('a runtime dependency range wins over the dev range of the same package', () => {
    const r = run({
      ...baseRoutes('2.0.0', [{ name: 'both' }]),
      [`${RAW}/both/main/package.json`]: pkgJson({
        dependencies: { [PKG]: '^1.0.0' },
        devDependencies: { [PKG]: '^2.0.0' },
      }),
    });
    expect(r.code).toBe(1);
    expect(r.out).toContain('| both | `^1.0.0` | ❌ DRIFT |');
  });

  it.fails('BUG: a package.json read that fails with 5xx is not reported as "no consumer"', () => {
    const r = run({
      ...baseRoutes('2.0.0', [{ name: 'drifted' }]),
      [`${RAW}/drifted/main/package.json`]: { status: 503, text: 'unavailable' },
    });
    expect(r.code === 0 && !/drifted/.test(r.out + r.err)).toBe(false);
  });

  it.fails('BUG: a truncated monorepo tree is not reported as a complete register', () => {
    const r = run({
      ...baseRoutes('2.0.0', [{ name: 'mono' }]),
      [`${RAW}/mono/main/package.json`]: pkgJson({ name: 'mono', workspaces: ['apps/*'] }),
      [`${API}/repos/${OWNER}/mono/git/trees/main?recursive=1`]: { json: { truncated: true, tree: [] } },
    });
    expect(r.code === 0 && !/truncated|incomplete/i.test(r.out + r.err)).toBe(false);
  });
});

describe('consumers.mjs — tokens, visibility and job summary', () => {
  it('without CONSUMERS_TOKEN: public endpoint, no auth headers, report says public only', () => {
    const r = run({
      ...baseRoutes('1.0.0', [{ name: 'app' }]),
      [`${RAW}/app/main/package.json`]: pkgJson({ dependencies: { [PKG]: '^1.0.0' } }),
    });
    expect(r.out).toContain('**public repos only**');
    for (const c of r.calls) expect(c.headers).not.toHaveProperty('authorization');
  });

  it('GITHUB_TOKEN lifts only the API rate limit: sent to api.github.com, never to raw', () => {
    const r = run(
      {
        ...baseRoutes('1.0.0', [{ name: 'app' }]),
        [`${RAW}/app/main/package.json`]: pkgJson({ dependencies: { [PKG]: '^1.0.0' } }),
      },
      undefined,
      { GITHUB_TOKEN: 'gh-actions-token' },
    );
    expect(r.out).toContain('**public repos only**');
    const apiCall = r.calls.find((c) => c.url.startsWith(API));
    expect(apiCall?.headers.authorization).toBe('Bearer gh-actions-token');
    const rawCall = r.calls.find((c) => c.url.startsWith('https://raw.githubusercontent.com'));
    expect(rawCall?.headers).not.toHaveProperty('authorization');
  });

  it('with CONSUMERS_TOKEN: lists /user/repos (private included) and authenticates raw reads', () => {
    const r = run(
      {
        [`https://registry.npmjs.org/${PKG}/latest`]: { json: { version: '1.0.0' } },
        [`${API}/user/repos?affiliation=owner&visibility=all&per_page=100&page=1`]: {
          json: repoList([{ name: 'private-app' }]),
        },
        [`${RAW}/private-app/main/package.json`]: pkgJson({ dependencies: { [PKG]: '^1.0.0' } }),
      },
      undefined,
      { CONSUMERS_TOKEN: 'owner-pat', GITHUB_TOKEN: 'ignored' },
    );
    expect(r.code).toBe(0);
    expect(r.out).toContain('public and private repos.');
    expect(r.out).toContain('| private-app | `^1.0.0` | ✅ |');
    const rawCall = r.calls.find((c) => c.url.startsWith('https://raw.githubusercontent.com'));
    expect(rawCall?.headers.authorization).toBe('Bearer owner-pat');
    const apiCall = r.calls.find((c) => c.url.startsWith(API));
    expect(apiCall?.headers.authorization).toBe('Bearer owner-pat');
  });

  it('appends the Markdown report to GITHUB_STEP_SUMMARY when set', () => {
    const summary = join(dir, 'summary.md');
    writeFileSync(summary, 'earlier step\n');
    const r = run(
      {
        ...baseRoutes('1.0.0', [{ name: 'app' }]),
        [`${RAW}/app/main/package.json`]: pkgJson({ dependencies: { [PKG]: '^1.0.0' } }),
      },
      undefined,
      { GITHUB_STEP_SUMMARY: summary },
    );
    const text = readFileSync(summary, 'utf8');
    expect(text.startsWith('earlier step\n')).toBe(true);
    expect(text).toContain('| app | `^1.0.0` | ✅ |');
    expect(text).not.toContain('::warning');
    expect(r.code).toBe(0);
  });
});
