// G4 gate: the committed dist/ must be exactly what `tsc` builds from src/.
// dist/ is checked in (the e2e self-test imports the package by name, which
// resolves to dist/), so a stale dist/ would make the self-test prove old code.
// Builds into a temp dir and compares every .js / .d.ts file both ways.
// Usage: npm run check:dist   (run it BEFORE `npm run build`)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const fresh = mkdtempSync(join(tmpdir(), 'dawn-test-kit-dist-'));
const tracked = (dir) =>
  existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.js') || f.endsWith('.d.ts')).sort()
    : [];

try {
  execFileSync('npx', ['tsc', '-p', 'tsconfig.json', '--outDir', fresh], { cwd: root, stdio: 'inherit' });
  const built = tracked(fresh);
  const committed = tracked(dist);
  const problems = [];
  for (const f of built) {
    if (!committed.includes(f)) problems.push(`missing from dist/: ${f}`);
    else if (!readFileSync(join(dist, f)).equals(readFileSync(join(fresh, f))))
      problems.push(`stale in dist/: ${f}`);
  }
  for (const f of committed) if (!built.includes(f)) problems.push(`not built from src/ (orphan): ${f}`);
  if (problems.length > 0) {
    console.error(`dist/ is out of sync with src/ — run \`npm run build\` and commit dist/:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`check:dist OK — ${built.length} files in dist/ match a fresh build of src/`);
} finally {
  rmSync(fresh, { recursive: true, force: true });
}
