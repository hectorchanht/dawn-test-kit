// Fleet consumer register for a shared @dawn-studio package — derived live,
// never hand-kept. Each app's package.json is the one owner of "which version
// do I use"; this script only reads it, so the register cannot go stale.
//
//   node scripts/consumers.mjs --package @dawn-studio/analytics --underlying posthog-js
//
// For every non-fork, non-archived repo of the owner it reads the root
// package.json (and, for workspaces / pnpm monorepos, every package.json in
// the tree) and reports:
//   adopted      — depends on --package (range + whether it admits the latest
//                  published version)
//   not adopted  — depends on --underlying directly but not on --package
//                  (a hand-copied setup the shared package was made to replace)
// Exit 1 when an adopter's range excludes the latest published version
// (version drift: a fix published here would never reach that app).
// Writes a Markdown report to stdout and, in GitHub Actions, the job summary.
//
// Reads use raw.githubusercontent.com; the GitHub API is used only to list
// repos and to walk monorepo trees. Visibility: with no CONSUMERS_TOKEN only
// PUBLIC repos are seen (the report says so). Set CONSUMERS_TOKEN (a read-only
// fine-grained PAT of the owner: Contents + Metadata read) to include private
// repos. GITHUB_TOKEN, when present, only lifts the API rate limit.
import { appendFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import semver from 'semver';

const { values: args } = parseArgs({
  options: {
    package: { type: 'string' },
    underlying: { type: 'string' },
    owner: { type: 'string', default: 'hectorchanht' },
  },
});
if (!args.package) {
  console.error('usage: consumers.mjs --package <name> [--underlying <dep>] [--owner <gh owner>]');
  process.exit(2);
}

const ownerToken = process.env.CONSUMERS_TOKEN || null;
const token = ownerToken ?? process.env.GITHUB_TOKEN;
const api = async (path) => {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': 'dawn-consumers-register',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) throw new Error(`GitHub API ${path} → ${res.status} ${await res.text()}`);
  return res.json();
};
const raw = async (repo, branch, path) => {
  const res = await fetch(`https://raw.githubusercontent.com/${args.owner}/${repo}/${branch}/${path}`, {
    headers: ownerToken ? { authorization: `Bearer ${ownerToken}` } : {},
  });
  return res.ok ? res.text() : null;
};

async function listRepos() {
  const repos = [];
  for (let page = 1; ; page++) {
    const batch = await api(
      ownerToken
        ? `/user/repos?affiliation=owner&visibility=all&per_page=100&page=${page}`
        : `/users/${args.owner}/repos?type=owner&per_page=100&page=${page}`,
    );
    repos.push(...batch.filter((r) => !r.fork && !r.archived));
    if (batch.length < 100) return repos;
  }
}

async function packageJsons(repo) {
  const rootText = await raw(repo.name, repo.default_branch, 'package.json');
  const rootPkg = rootText ? safeJson(rootText) : null;
  const isMonorepo =
    (rootPkg && rootPkg.workspaces) ||
    (await raw(repo.name, repo.default_branch, 'pnpm-workspace.yaml')) !== null;
  const found = rootPkg ? [{ path: 'package.json', pkg: rootPkg }] : [];
  if (!isMonorepo) return found;
  const tree = await api(`/repos/${args.owner}/${repo.name}/git/trees/${repo.default_branch}?recursive=1`);
  const paths = tree.tree
    .map((t) => t.path)
    .filter((p) => p.endsWith('/package.json') && !p.includes('node_modules/'));
  for (const path of paths) {
    const text = await raw(repo.name, repo.default_branch, path);
    const pkg = text ? safeJson(text) : null;
    if (pkg) found.push({ path, pkg });
  }
  return found;
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const depRange = (pkg, name) =>
  pkg.dependencies?.[name] ?? pkg.devDependencies?.[name] ?? pkg.peerDependencies?.[name] ?? null;

const latest = (await (await fetch(`https://registry.npmjs.org/${args.package}/latest`)).json()).version;
const self = `${args.package.replace('@dawn-studio/', 'dawn-')}`;

const adopted = [];
const notAdopted = [];
for (const repo of await listRepos()) {
  if (repo.name === self) continue;
  for (const { path, pkg } of await packageJsons(repo)) {
    if (pkg.name === args.package) continue; // the package itself / its smoke fixtures
    const range = depRange(pkg, args.package);
    const where = path === 'package.json' ? repo.name : `${repo.name}/${path.replace(/\/package\.json$/, '')}`;
    if (range) {
      const local = range.startsWith('file:') || range.startsWith('link:') || range.startsWith('workspace:');
      const ok = range === '*' || range === 'latest' || local || semver.satisfies(latest, range);
      adopted.push({ where, range, ok, local });
    } else if (args.underlying && depRange(pkg, args.underlying)) {
      notAdopted.push({ where, underlying: depRange(pkg, args.underlying) });
    }
  }
}

const drift = adopted.filter((a) => !a.ok);
const lines = [
  `## Consumers of \`${args.package}\` (latest published: ${latest})`,
  '',
  `Derived ${new Date().toISOString()} from every non-fork, non-archived \`${args.owner}\` repo's package.json — ` +
    (ownerToken ? 'public and private repos.' : '**public repos only** (set the CONSUMERS_TOKEN secret to include private repos).'),
  '',
  `### Adopted (${adopted.length})`,
  '',
  ...(adopted.length
    ? ['| Repo | Range | Admits latest? |', '| --- | --- | --- |', ...adopted.map((a) => `| ${a.where} | \`${a.range}\` | ${a.ok ? (a.local ? '✅ (local link)' : '✅') : '❌ DRIFT'} |`)]
    : ['_None yet._']),
  '',
];
if (args.underlying) {
  lines.push(
    `### Uses \`${args.underlying}\` directly, not \`${args.package}\` (${notAdopted.length})`,
    '',
    ...(notAdopted.length
      ? ['| Repo | ' + args.underlying + ' |', '| --- | --- |', ...notAdopted.map((n) => `| ${n.where} | \`${n.underlying}\` |`)]
      : ['_None._']),
    '',
  );
}
const report = lines.join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
for (const n of notAdopted) {
  console.log(`::warning title=not adopted::${n.where} uses ${args.underlying} directly instead of ${args.package}`);
}
if (drift.length > 0) {
  for (const d of drift) {
    console.log(`::error title=version drift::${d.where} pins ${args.package}@${d.range}, which excludes latest ${latest}`);
  }
  process.exit(1);
}
