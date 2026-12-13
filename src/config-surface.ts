// CONFIG-SURFACE guard (conv-458): a published @dawn-studio lib exposes its
// behaviour as options with exported defaults, documented in its README —
// never hidden constants. Checked from the BUILT package (what npm ships):
//   1. its type entry (.d.ts, followed through re-exports) exports at least one
//      options type (a PascalCase name ending in Options / Config / Settings / Props);
//   2. its runtime entry exports at least one option-defaults object
//      (DEFAULT_*_OPTIONS / _CONFIG / _SETTINGS / _PROPS or defaults*), so
//      callers can read and spread the defaults;
//   3. its README has an Options / Configuration / Settings heading and names
//      every key of every option-defaults object in backticks.
// A lib with genuinely nothing to configure opts out explicitly, with a reason:
//   package.json  "dawn": { "configSurface": "none — <why>" }
// No dependencies: this module must stay importable without @playwright/test.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface ConfigSurfaceOptions {
  /** Export names that count as an options type. */
  optionsTypePattern?: RegExp;
  /** Export names that count as a defaults value. */
  defaultsPattern?: RegExp;
  /**
   * Defaults exports that hold OPTION defaults (as opposed to data tables such
   * as DEFAULT_LANG_NAMES): at least one is required, and each of its keys must
   * be documented in the README.
   */
  optionDefaultsPattern?: RegExp;
  /** README heading that must introduce the options. */
  readmeHeadingPattern?: RegExp;
  /** Require every key of every defaults object to appear in the README as `key`. */
  requireReadmeKeys?: boolean;
  /** Minimum length of an opt-out reason after "none". */
  optOutMinReason?: number;
}

export const DEFAULT_CONFIG_SURFACE_OPTIONS: Readonly<Required<ConfigSurfaceOptions>> = Object.freeze({
  optionsTypePattern: /^[A-Z][A-Za-z0-9]*(Options|Config|Settings|Props)$/,
  defaultsPattern: /^(DEFAULT_[A-Z0-9_]+|defaults|defaults?[A-Z][A-Za-z0-9]*)$/,
  optionDefaultsPattern: /^(DEFAULT_[A-Z0-9_]*(OPTIONS|CONFIG|SETTINGS|PROPS)|defaults|defaults?[A-Z][A-Za-z0-9]*)$/,
  readmeHeadingPattern: /^#{1,6}[^\n]*\b(Options|Configuration|Config|Settings)\b/im,
  requireReadmeKeys: true,
  optOutMinReason: 12,
});

export interface ConfigSurfaceInput {
  /** The package.json object. */
  pkg: Record<string, unknown>;
  /** Names exported by the type entry (see collectDtsExports). */
  typeExports: string[];
  /** The runtime entry's namespace object. */
  runtime: Record<string, unknown>;
  /** README text ('' when absent). */
  readme: string;
}

export interface ConfigSurfaceResult {
  ok: boolean;
  /** Set when the package opted out; the reason it gave. */
  optOut?: string;
  optionsTypes: string[];
  defaults: string[];
  problems: string[];
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof RegExp);

/** Pure decision: does this package expose a config surface? */
export function evaluateConfigSurface(
  input: ConfigSurfaceInput,
  options: ConfigSurfaceOptions = {},
): ConfigSurfaceResult {
  const o = { ...DEFAULT_CONFIG_SURFACE_OPTIONS, ...options };
  const dawn = input.pkg.dawn;
  const optOutRaw = isPlainObject(dawn) ? dawn.configSurface : undefined;
  if (typeof optOutRaw === 'string') {
    const m = /^none\b[\s:—–-]*(.*)$/s.exec(optOutRaw.trim());
    if (m && (m[1] ?? '').trim().length >= o.optOutMinReason) {
      return { ok: true, optOut: (m[1] ?? '').trim(), optionsTypes: [], defaults: [], problems: [] };
    }
    return {
      ok: false,
      optionsTypes: [],
      defaults: [],
      problems: [
        `package.json dawn.configSurface opt-out must read "none — <reason of ${o.optOutMinReason}+ chars>", got ${JSON.stringify(optOutRaw)}`,
      ],
    };
  }

  const problems: string[] = [];
  const optionsTypes = [...new Set(input.typeExports.filter((n) => o.optionsTypePattern.test(n)))].sort();
  if (optionsTypes.length === 0)
    problems.push(`no exported options type (an export whose name matches ${o.optionsTypePattern})`);

  const defaults = Object.keys(input.runtime)
    .filter((n) => o.defaultsPattern.test(n) && typeof input.runtime[n] === 'object' && input.runtime[n] !== null)
    .sort();
  const defaultObjects = defaults.filter((n) => o.optionDefaultsPattern.test(n) && isPlainObject(input.runtime[n]));
  if (defaultObjects.length === 0)
    problems.push(`no exported option-defaults object (a runtime export named like DEFAULT_FOO_OPTIONS whose value is a plain object, matching ${o.optionDefaultsPattern})`);

  if (!input.readme) problems.push('no README.md in the package');
  else {
    if (!o.readmeHeadingPattern.test(input.readme))
      problems.push('README has no Options / Configuration / Settings heading');
    if (o.requireReadmeKeys) {
      for (const name of defaultObjects) {
        const keys = Object.keys(input.runtime[name] as Record<string, unknown>);
        const missing = keys.filter((k) => !input.readme.includes('`' + k + '`'));
        if (missing.length) problems.push(`README does not document ${name} keys: ${missing.map((k) => '`' + k + '`').join(', ')}`);
      }
    }
  }
  return { ok: problems.length === 0, optionsTypes, defaults, problems };
}

const EXPORT_DECL = /^\s*export\s+(?:declare\s+)?(?:default\s+)?(?:abstract\s+)?(?:interface|type|const|let|var|function|class|enum|namespace)\s+([A-Za-z_$][\w$]*)/gm;
const EXPORT_LIST = /export\s+(?:type\s+)?\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?/g;
const EXPORT_STAR = /export\s+\*\s+(?:as\s+([A-Za-z_$][\w$]*)\s+)?from\s*['"]([^'"]+)['"]/g;

function resolveDts(fromFile: string, spec: string): string | undefined {
  if (!spec.startsWith('.')) return undefined;
  const base = resolve(dirname(fromFile), spec);
  const stem = base.replace(/\.(m|c)?js$/, '');
  for (const c of [`${stem}.d.ts`, `${stem}.d.mts`, `${base}.d.ts`, join(base, 'index.d.ts')]) if (existsSync(c)) return c;
  return undefined;
}

/** Names a .d.ts entry exports, following relative re-exports. */
export function collectDtsExports(file: string, seen = new Set<string>()): string[] {
  if (seen.has(file) || !existsSync(file)) return [];
  seen.add(file);
  const text = readFileSync(file, 'utf8');
  const names: string[] = [];
  for (const m of text.matchAll(EXPORT_DECL)) names.push(m[1]!);
  for (const m of text.matchAll(EXPORT_LIST)) {
    for (const part of m[1]!.split(',')) {
      const t = part.trim().replace(/^type\s+/, '');
      if (!t) continue;
      const as = /\bas\s+([A-Za-z_$][\w$]*)$/.exec(t);
      names.push(as ? as[1]! : t.split(/\s+/)[0]!);
    }
  }
  for (const m of text.matchAll(EXPORT_STAR)) {
    if (m[1]) names.push(m[1]);
    else {
      const target = resolveDts(file, m[2]!);
      if (target) names.push(...collectDtsExports(target, seen));
    }
  }
  return names;
}

type ExportTarget = string | { types?: ExportTarget; import?: ExportTarget; default?: ExportTarget; [k: string]: unknown };

function pick(target: ExportTarget | undefined, keys: string[]): string | undefined {
  if (typeof target === 'string') return target;
  if (!target) return undefined;
  for (const k of keys) {
    const v = pick(target[k] as ExportTarget | undefined, keys);
    if (v) return v;
  }
  return undefined;
}

/** Resolve a package's type and runtime entry files from its package.json. */
export function packageEntries(pkgDir: string, pkg: Record<string, unknown>): { types?: string; runtime?: string } {
  const exp = pkg.exports as Record<string, ExportTarget> | ExportTarget | undefined;
  const root = typeof exp === 'object' && exp !== null && '.' in exp ? (exp as Record<string, ExportTarget>)['.'] : (exp as ExportTarget | undefined);
  const types = pick(root, ['types']) ?? (pkg.types as string | undefined) ?? (pkg.typings as string | undefined);
  const runtime = pick(root, ['import', 'default', 'node', 'require']) ?? (pkg.module as string | undefined) ?? (pkg.main as string | undefined);
  const abs = (p?: string) => (p ? (isAbsolute(p) ? p : join(pkgDir, p)) : undefined);
  return { types: abs(types), runtime: abs(runtime) };
}

/** Check a built package directory (what npm would ship). */
export async function checkConfigSurface(pkgDir: string, options: ConfigSurfaceOptions = {}): Promise<ConfigSurfaceResult> {
  const dir = resolve(pkgDir);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, unknown>;
  const readmePath = join(dir, 'README.md');
  const readme = existsSync(readmePath) ? readFileSync(readmePath, 'utf8') : '';
  const entries = packageEntries(dir, pkg);
  const problems: string[] = [];
  const typeExports = entries.types && existsSync(entries.types) ? collectDtsExports(entries.types) : [];
  if (!entries.types || !existsSync(entries.types)) problems.push(`type entry not found (${entries.types ?? 'no "types"'}) — build first`);
  let runtime: Record<string, unknown> = {};
  if (!entries.runtime || !existsSync(entries.runtime)) problems.push(`runtime entry not found (${entries.runtime ?? 'no "main"/"exports"'}) — build first`);
  else {
    try {
      runtime = (await import(pathToFileURL(entries.runtime).href)) as Record<string, unknown>;
    } catch (e) {
      problems.push(`runtime entry failed to import: ${(e as Error).message}`);
    }
  }
  const result = evaluateConfigSurface({ pkg, typeExports, runtime, readme }, options);
  if (result.optOut) return result;
  const all = [...problems, ...result.problems];
  return { ...result, ok: all.length === 0, problems: all };
}

/** Human-readable report line(s). */
export function formatConfigSurface(name: string, r: ConfigSurfaceResult): string {
  if (r.optOut) return `config-surface: ${name} OPT-OUT — ${r.optOut}`;
  if (r.ok) return `config-surface: ${name} OK — options types [${r.optionsTypes.join(', ')}], defaults [${r.defaults.join(', ')}]`;
  return [`config-surface: ${name} FAIL`, ...r.problems.map((p) => `  - ${p}`)].join('\n');
}
