import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';

/** A viewport size in CSS px. */
export interface ViewportSize {
  width: number;
  height: number;
}

export interface DawnTestKitConfigOptions {
  /**
   * Base URL the tests run against. Defaults to `process.env.BASE_URL`;
   * leave both unset for apps that serve themselves via `webServer`.
   */
  baseURL?: string;
  /** Playwright webServer block, passed through untouched. */
  webServer?: PlaywrightTestConfig['webServer'];
  /** Directory Playwright scans for specs. Default './e2e'. */
  testDir?: string;
  /** Per-test timeout in ms. Default 30s. */
  timeout?: number;
  /** `expect()` timeout in ms. Default 5s. */
  expectTimeout?: number;
  /** Retries. Default 0 — the fleet standard is a red test means a real look, not a re-roll. */
  retries?: number;
  /** Playwright reporter. Default `[['list']]`. */
  reporter?: PlaywrightTestConfig['reporter'];
  /**
   * Extra top-level `use` settings, merged over the defaults
   * (`trace: 'on-first-retry'`, `screenshot: 'only-on-failure'`) and under `baseURL`.
   */
  use?: PlaywrightTestConfig['use'];
  /** Device preset the `mobile-360` project starts from. Default 'Pixel 7'. */
  mobileDevice?: string;
  /** Viewport of the `mobile-360` project. Default 360×800 (the NO STRETCH width). */
  mobileViewport?: ViewportSize;
  /** Device preset the `desktop` project starts from. Default 'Desktop Chrome'. */
  desktopDevice?: string;
  /** Viewport of the `desktop` project. Default 1280×800. */
  desktopViewport?: ViewportSize;
  /**
   * Replace the generated `mobile-360` + `desktop` projects entirely.
   * Leave unset to keep the fleet pair.
   */
  projects?: PlaywrightTestConfig['projects'];
}

/** createConfig's defaults, exported so callers can read and spread them. */
export const DEFAULT_CONFIG_OPTIONS = Object.freeze({
  testDir: './e2e',
  timeout: 30_000,
  expectTimeout: 5_000,
  retries: 0,
  reporter: Object.freeze([Object.freeze(['list'] as const)]),
  use: Object.freeze({
    trace: 'on-first-retry' as const,
    screenshot: 'only-on-failure' as const,
  }),
  mobileDevice: 'Pixel 7',
  mobileViewport: Object.freeze({ width: 360, height: 800 }),
  desktopDevice: 'Desktop Chrome',
  desktopViewport: Object.freeze({ width: 1280, height: 800 }),
});

function device(name: string): (typeof devices)[string] {
  const preset = devices[name];
  if (!preset) throw new Error(`createConfig: unknown Playwright device "${name}"`);
  return preset;
}

/**
 * The Dawn fleet Playwright config. Two projects unless `projects` replaces them:
 * - `mobile-360` — 360px wide, the fleet's narrowest phone width and the
 *   width the NO STRETCH rule is pinned at.
 * - `desktop` — a standard 1280px desktop viewport.
 * Trace is captured on first retry so a flake leaves evidence.
 */
export function createConfig(options: DawnTestKitConfigOptions = {}): PlaywrightTestConfig {
  const d = DEFAULT_CONFIG_OPTIONS;
  return defineConfig({
    testDir: options.testDir ?? d.testDir,
    timeout: options.timeout ?? d.timeout,
    expect: { timeout: options.expectTimeout ?? d.expectTimeout },
    retries: options.retries ?? d.retries,
    reporter: options.reporter ?? (d.reporter.map((r) => [...r]) as PlaywrightTestConfig['reporter']),
    use: {
      ...d.use,
      ...options.use,
      baseURL: options.baseURL ?? options.use?.baseURL ?? process.env.BASE_URL,
    },
    projects: options.projects ?? [
      {
        name: 'mobile-360',
        use: {
          ...device(options.mobileDevice ?? d.mobileDevice),
          viewport: { ...(options.mobileViewport ?? d.mobileViewport) },
        },
      },
      {
        name: 'desktop',
        use: {
          ...device(options.desktopDevice ?? d.desktopDevice),
          viewport: { ...(options.desktopViewport ?? d.desktopViewport) },
        },
      },
    ],
    webServer: options.webServer,
  });
}
