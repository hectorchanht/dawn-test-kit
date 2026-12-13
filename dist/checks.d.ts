import { type Page } from '@playwright/test';
import { type PageErrorPattern } from './errors.js';
import { type MediaCardOptions, type MediaCardResult } from './media-card.js';
export interface NoHorizontalOverflowOptions {
    /** Sub-pixel rounding allowance in px. Default 0 — the rule is strict. */
    tolerance?: number;
    /** Most offending elements named in the failure message. Default 5. */
    maxOffenders?: number;
    /** Selector of the elements scanned for offenders. Default 'body *'. */
    scope?: string;
}
/** expectNoHorizontalOverflow defaults. */
export declare const DEFAULT_NO_HORIZONTAL_OVERFLOW_OPTIONS: Readonly<{
    tolerance: 0;
    maxOffenders: 5;
    scope: "body *";
}>;
/**
 * Dawn NO STRETCH rule as a test: the document must not scroll horizontally.
 * Run it at the 360px project (createConfig's `mobile-360`) — a stretched or
 * overflowing page is a launch-blocking defect at the narrowest phone width.
 * The failure message names the elements sticking out past the viewport.
 */
export declare function expectNoHorizontalOverflow(page: Page, options?: NoHorizontalOverflowOptions): Promise<void>;
export interface PageErrorOptions {
    /** Console/page errors matching any pattern (substring or RegExp) don't count. Default none. */
    ignore?: PageErrorPattern[];
}
/** watchPageErrors / expectNoPageErrors defaults: every error counts. */
export declare const DEFAULT_PAGE_ERROR_OPTIONS: Readonly<{
    ignore: readonly PageErrorPattern[];
}>;
export interface PageErrorCollector {
    /** Live list of every error seen so far (unfiltered). */
    readonly errors: string[];
    /** Fail the test if any non-ignored error was collected. */
    assertNone: () => void;
    /** Stop listening. */
    detach: () => void;
}
/**
 * Attach console-error + pageerror listeners to a page and collect them.
 * Pair with `collector.assertNone()` at the end of a flow — or use
 * `expectNoPageErrors(page, flow)` which does both in one call.
 */
export declare function watchPageErrors(page: Page, options?: PageErrorOptions): PageErrorCollector;
/**
 * Run a flow while watching the page, then fail if it produced any console
 * error or uncaught page error. Attach happens before the flow runs, so
 * navigation errors inside the flow are caught too.
 *
 *   await expectNoPageErrors(page, async () => {
 *     await page.goto('/');
 *     await page.getByRole('button', { name: 'Save' }).click();
 *   });
 */
export declare function expectNoPageErrors(page: Page, flow: (page: Page) => Promise<void>, options?: PageErrorOptions): Promise<void>;
/**
 * No-flow form: reloads the page's current URL under the watcher and fails on
 * any error the load produces. (Listeners only see errors raised after they
 * attach, so a no-flow check that did not reload could never fail.)
 * Navigate first — on `about:blank` this throws instead of passing vacuously.
 *
 *   await page.goto('/pricing');
 *   await expectNoPageErrors(page, { ignore: [/favicon/] });
 */
export declare function expectNoPageErrors(page: Page, options?: PageErrorOptions): Promise<void>;
/**
 * Dawn LINK MEDIA CARD rule as a test: the served HTML must carry og:title,
 * og:description, a dedicated 1200x630 og:image at an absolute URL, and
 * twitter:card. Pass a Playwright Page (its current HTML is read) or a raw
 * HTML string. Returns the parsed card for further assertions.
 */
export declare function expectMediaCard(input: Page | string, options?: MediaCardOptions): Promise<MediaCardResult>;
export interface ThemeScopeOptions {
    /**
     * Expected accent colour (any CSS colour). When given, the scope's
     * `--color-accent` must resolve to exactly this colour.
     */
    accent?: string;
    /**
     * Require at least one control (button/input/select/textarea/role=button
     * or switch) inside the scope. Default true.
     */
    requireControl?: boolean;
    /** Selector of the control whose paint is checked (first match in the scope). */
    controlSelector?: string;
    /** Accent custom property read on the scope. Default '--color-accent'. */
    accentVar?: string;
}
/** expectThemeScope defaults (`accent` has none: unset means "any resolved colour"). */
export declare const DEFAULT_THEME_SCOPE_OPTIONS: Readonly<{
    requireControl: true;
    controlSelector: "button, input, select, textarea, [role=\"button\"], [role=\"switch\"]";
    accentVar: "--color-accent";
}>;
export interface ThemeScopeResult {
    /** Resolved accent token (`accentVar`, default `--color-accent`) on the scope element. */
    accent: string;
    /** Computed background of the first control in the scope, if any. */
    controlBackground: string | null;
}
/**
 * Computed-style spot check for an Astryx-themed scope — the fleet waves
 * learned that a wrong CSS cascade order silently leaves Astryx controls
 * unpainted (transparent backgrounds, no error anywhere). This check makes
 * that failure loud: the scope must exist, its `--color-accent` token must
 * resolve (and match `accent` when given), and its first control must have a
 * painted (non-transparent) background.
 */
export declare function expectThemeScope(page: Page, selector: string, options?: ThemeScopeOptions): Promise<ThemeScopeResult>;
//# sourceMappingURL=checks.d.ts.map