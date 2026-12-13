import { type PlaywrightTestConfig } from '@playwright/test';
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
export declare const DEFAULT_CONFIG_OPTIONS: Readonly<{
    testDir: "./e2e";
    timeout: 30000;
    retries: 0;
}>;
/**
 * The Dawn fleet Playwright config. Two projects, always:
 * - `mobile-360` — 360px wide, the fleet's narrowest phone width and the
 *   width the NO STRETCH rule is pinned at.
 * - `desktop` — a standard 1280px desktop viewport.
 * Trace is captured on first retry so a flake leaves evidence.
 */
export declare function createConfig(options?: DawnTestKitConfigOptions): PlaywrightTestConfig;
//# sourceMappingURL=config.d.ts.map