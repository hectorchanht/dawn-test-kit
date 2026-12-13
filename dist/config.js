import { defineConfig, devices } from '@playwright/test';
/** createConfig's defaults, exported so callers can read and spread them. */
export const DEFAULT_CONFIG_OPTIONS = Object.freeze({
    testDir: './e2e',
    timeout: 30_000,
    expectTimeout: 5_000,
    retries: 0,
    reporter: Object.freeze([Object.freeze(['list'])]),
    use: Object.freeze({
        trace: 'on-first-retry',
        screenshot: 'only-on-failure',
    }),
    mobileDevice: 'Pixel 7',
    mobileViewport: Object.freeze({ width: 360, height: 800 }),
    desktopDevice: 'Desktop Chrome',
    desktopViewport: Object.freeze({ width: 1280, height: 800 }),
});
function device(name) {
    const preset = devices[name];
    if (!preset)
        throw new Error(`createConfig: unknown Playwright device "${name}"`);
    return preset;
}
/**
 * The Dawn fleet Playwright config. Two projects unless `projects` replaces them:
 * - `mobile-360` — 360px wide, the fleet's narrowest phone width and the
 *   width the NO STRETCH rule is pinned at.
 * - `desktop` — a standard 1280px desktop viewport.
 * Trace is captured on first retry so a flake leaves evidence.
 */
export function createConfig(options = {}) {
    const d = DEFAULT_CONFIG_OPTIONS;
    return defineConfig({
        testDir: options.testDir ?? d.testDir,
        timeout: options.timeout ?? d.timeout,
        expect: { timeout: options.expectTimeout ?? d.expectTimeout },
        retries: options.retries ?? d.retries,
        reporter: options.reporter ?? d.reporter.map((r) => [...r]),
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
//# sourceMappingURL=config.js.map