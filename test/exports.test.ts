import { describe, expect, it } from 'vitest';
import * as src from '../src/index.js';

// The barrel is the package's public surface: dropping a name from
// src/index.ts must fail a test, not only a consumer's build. The e2e self-test
// imports the four expect* helpers + createConfig by package name; this pins
// the rest (pure cores and the collector) too.
const PUBLIC_API = [
  'checkConfigSurface',
  'collectDtsExports',
  'createConfig',
  'evaluateConfigSurface',
  'formatConfigSurface',
  'packageEntries',
  'evaluateOverflow',
  'expectMediaCard',
  'expectNoHorizontalOverflow',
  'expectNoPageErrors',
  'expectThemeScope',
  'filterPageErrors',
  'isIgnoredError',
  'parseMediaCard',
  'parseMetaTags',
  'watchPageErrors',
].sort();
const PUBLIC_DEFAULTS = [
  'DEFAULT_CONFIG_OPTIONS',
  'DEFAULT_CONFIG_SURFACE_OPTIONS',
  'DEFAULT_MEDIA_CARD_OPTIONS',
  'DEFAULT_NO_HORIZONTAL_OVERFLOW_OPTIONS',
  'DEFAULT_PAGE_ERROR_OPTIONS',
  'DEFAULT_THEME_SCOPE_OPTIONS',
];

describe('public API', () => {
  it('src/index.ts exports exactly the public API, all functions', () => {
    expect(Object.keys(src).sort()).toEqual([...PUBLIC_API, ...PUBLIC_DEFAULTS].sort());
    for (const name of PUBLIC_DEFAULTS) expect(Object.isFrozen((src as Record<string, unknown>)[name])).toBe(true);
    for (const name of PUBLIC_API) expect(typeof (src as Record<string, unknown>)[name]).toBe('function');
  });

  it('the committed dist/ (what the package name resolves to) exports the same surface', async () => {
    const dist = await import('@dawn-studio/test-kit');
    expect(Object.keys(dist).sort()).toEqual([...PUBLIC_API, ...PUBLIC_DEFAULTS].sort());
  });
});
