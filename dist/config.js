import { defineConfig, devices } from '@playwright/test';
/**
 * The Dawn fleet Playwright config. Two projects, always:
 * - `mobile-360` — 360px wide, the fleet's narrowest phone width and the
 *   width the NO STRETCH rule is pinned at.
 * - `desktop` — a standard 1280px desktop viewport.
 * Trace is captured on first retry so a flake leaves evidence.
 */
export function createConfig(options = {}) {
    return defineConfig({
        testDir: options.testDir ?? './e2e',
        timeout: options.timeout ?? 30_000,
        expect: { timeout: 5_000 },
        retries: options.retries ?? 0,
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
//# sourceMappingURL=config.js.map