import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';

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
  /** Retries. Default 0 — the fleet standard is a red test means a real look, not a re-roll. */
  retries?: number;
}

/** createConfig's defaults, exported so callers can read and spread them. */
export const DEFAULT_CONFIG_OPTIONS = Object.freeze({
  testDir: './e2e',
  timeout: 30_000,
  retries: 0,
});

/**
 * The Dawn fleet Playwright config. Two projects, always:
 * - `mobile-360` — 360px wide, the fleet's narrowest phone width and the
 *   width the NO STRETCH rule is pinned at.
 * - `desktop` — a standard 1280px desktop viewport.
 * Trace is captured on first retry so a flake leaves evidence.
 */
export function createConfig(options: DawnTestKitConfigOptions = {}): PlaywrightTestConfig {
  return defineConfig({
    testDir: options.testDir ?? DEFAULT_CONFIG_OPTIONS.testDir,
    timeout: options.timeout ?? DEFAULT_CONFIG_OPTIONS.timeout,
    expect: { timeout: 5_000 },
    retries: options.retries ?? DEFAULT_CONFIG_OPTIONS.retries,
    reporter: [['list']],
    use: {
      baseURL: options.baseURL ?? process.env.BASE_URL,
      trace: 'on-first-retry',
      screenshot: 'only-on-failure',
    },
    projects: [
      {
        name: 'mobile-360',
        use: {
          ...devices['Pixel 7'],
          viewport: { width: 360, height: 800 },
        },
      },
      {
        name: 'desktop',
        use: {
          ...devices['Desktop Chrome'],
          viewport: { width: 1280, height: 800 },
        },
      },
    ],
    webServer: options.webServer,
  });
}
