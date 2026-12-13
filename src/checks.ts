import { expect, type Page } from '@playwright/test';
import { filterPageErrors, type PageErrorPattern } from './errors.js';
import { parseMediaCard, type MediaCardOptions, type MediaCardResult } from './media-card.js';
import { evaluateOverflow, type OverflowMeasurement } from './overflow.js';

/* ------------------------------------------------------------------ */
/* NO STRETCH — no horizontal overflow                                 */
/* ------------------------------------------------------------------ */

export interface NoHorizontalOverflowOptions {
  /** Sub-pixel rounding allowance in px. Default 0 — the rule is strict. */
  tolerance?: number;
  /** Most offending elements named in the failure message. Default 5. */
  maxOffenders?: number;
  /** Selector of the elements scanned for offenders. Default 'body *'. */
  scope?: string;
}

/** expectNoHorizontalOverflow defaults. */
export const DEFAULT_NO_HORIZONTAL_OVERFLOW_OPTIONS = Object.freeze({
  tolerance: 0,
  maxOffenders: 5,
  scope: 'body *',
});

/**
 * Dawn NO STRETCH rule as a test: the document must not scroll horizontally.
 * Run it at the 360px project (createConfig's `mobile-360`) — a stretched or
 * overflowing page is a launch-blocking defect at the narrowest phone width.
 * The failure message names the elements sticking out past the viewport.
 */
export async function expectNoHorizontalOverflow(
  page: Page,
  options: NoHorizontalOverflowOptions = {},
): Promise<void> {
  const d = DEFAULT_NO_HORIZONTAL_OVERFLOW_OPTIONS;
  const tolerance = options.tolerance ?? d.tolerance;
  const args = {
    tol: tolerance,
    max: options.maxOffenders ?? d.maxOffenders,
    scope: options.scope ?? d.scope,
  };
  const measurement = await page.evaluate(({ tol, max, scope }): OverflowMeasurement => {
    const innerWidth = window.innerWidth;
    const offenders: string[] = [];
    const describe = (el: Element): string => {
      let text = el.tagName.toLowerCase();
      if (el.id) text += `#${el.id}`;
      const classes = Array.from(el.classList).slice(0, 2);
      if (classes.length > 0) text += `.${classes.join('.')}`;
      return text;
    };
    for (const el of Array.from(document.querySelectorAll(scope))) {
      if (offenders.length >= max) break;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.right > innerWidth + tol) {
        offenders.push(describe(el));
      }
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
      offenders,
    };
  }, args);
  const result = evaluateOverflow(measurement, tolerance);
  expect(result.ok, result.message).toBe(true);
}

/* ------------------------------------------------------------------ */
/* Zero page errors                                                    */
/* ------------------------------------------------------------------ */

export interface PageErrorOptions {
  /** Console/page errors matching any pattern (substring or RegExp) don't count. Default none. */
  ignore?: PageErrorPattern[];
}

/** watchPageErrors / expectNoPageErrors defaults: every error counts. */
export const DEFAULT_PAGE_ERROR_OPTIONS = Object.freeze({
  ignore: Object.freeze([]) as readonly PageErrorPattern[],
});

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
export function watchPageErrors(page: Page, options: PageErrorOptions = {}): PageErrorCollector {
  const errors: string[] = [];
  const onConsole = (msg: { type(): string; text(): string }) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  };
  const onPageError = (err: Error) => {
    errors.push(`pageerror: ${err.message}`);
  };
  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  return {
    errors,
    assertNone() {
      const counted = filterPageErrors(errors, options.ignore ?? [...DEFAULT_PAGE_ERROR_OPTIONS.ignore]);
      expect(
        counted,
        `Expected no page errors, but ${counted.length} occurred:\n${counted.join('\n')}`,
      ).toEqual([]);
    },
    detach() {
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
    },
  };
}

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
export async function expectNoPageErrors(
  page: Page,
  flow: (page: Page) => Promise<void>,
  options?: PageErrorOptions,
): Promise<void>;
/**
 * No-flow form: reloads the page's current URL under the watcher and fails on
 * any error the load produces. (Listeners only see errors raised after they
 * attach, so a no-flow check that did not reload could never fail.)
 * Navigate first — on `about:blank` this throws instead of passing vacuously.
 *
 *   await page.goto('/pricing');
 *   await expectNoPageErrors(page, { ignore: [/favicon/] });
 */
export async function expectNoPageErrors(page: Page, options?: PageErrorOptions): Promise<void>;
export async function expectNoPageErrors(
  page: Page,
  flowOrOptions?: ((page: Page) => Promise<void>) | PageErrorOptions,
  maybeOptions?: PageErrorOptions,
): Promise<void> {
  const flow = typeof flowOrOptions === 'function' ? flowOrOptions : reloadCurrentPage;
  const options = (typeof flowOrOptions === 'function' ? maybeOptions : flowOrOptions) ?? {};
  const collector = watchPageErrors(page, options);
  try {
    await flow(page);
  } finally {
    collector.detach();
  }
  collector.assertNone();
}

async function reloadCurrentPage(page: Page): Promise<void> {
  if (page.url() === 'about:blank') {
    throw new Error(
      'expectNoPageErrors(page, options) reloads the current page, but the page is on ' +
        'about:blank — navigate first (page.goto) or pass a flow: expectNoPageErrors(page, flow).',
    );
  }
  await page.reload();
}

/* ------------------------------------------------------------------ */
/* LINK MEDIA CARD                                                     */
/* ------------------------------------------------------------------ */

/**
 * Dawn LINK MEDIA CARD rule as a test: the served HTML must carry og:title,
 * og:description, a dedicated 1200x630 og:image at an absolute URL, and
 * twitter:card. Pass a Playwright Page (its current HTML is read) or a raw
 * HTML string. Returns the parsed card for further assertions.
 */
export async function expectMediaCard(
  input: Page | string,
  options: MediaCardOptions = {},
): Promise<MediaCardResult> {
  const html = typeof input === 'string' ? input : await input.content();
  const result = parseMediaCard(html, options);
  expect(
    result.ok,
    `Link media card incomplete:\n${result.missing.map((m) => `- ${m}`).join('\n')}`,
  ).toBe(true);
  return result;
}

/* ------------------------------------------------------------------ */
/* Astryx theme scope                                                  */
/* ------------------------------------------------------------------ */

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
export const DEFAULT_THEME_SCOPE_OPTIONS = Object.freeze({
  requireControl: true,
  controlSelector: 'button, input, select, textarea, [role="button"], [role="switch"]',
  accentVar: '--color-accent',
});

export interface ThemeScopeResult {
  /** Resolved accent token (`accentVar`, default `--color-accent`) on the scope element. */
  accent: string;
  /** Computed background of the first control in the scope, if any. */
  controlBackground: string | null;
}

interface ThemeScopeProbe {
  found: boolean;
  accent: string;
  accentRgb: string;
  expectedRgb: string;
  controlBackground: string | null;
  controlTag: string | null;
}

/**
 * Computed-style spot check for an Astryx-themed scope — the fleet waves
 * learned that a wrong CSS cascade order silently leaves Astryx controls
 * unpainted (transparent backgrounds, no error anywhere). This check makes
 * that failure loud: the scope must exist, its `--color-accent` token must
 * resolve (and match `accent` when given), and its first control must have a
 * painted (non-transparent) background.
 */
export async function expectThemeScope(
  page: Page,
  selector: string,
  options: ThemeScopeOptions = {},
): Promise<ThemeScopeResult> {
  const d = DEFAULT_THEME_SCOPE_OPTIONS;
  const accentVar = options.accentVar ?? d.accentVar;
  const probe = await page.evaluate(
    (args: {
      selector: string;
      expectedAccent: string | null;
      accentVar: string;
      controlSelector: string;
    }): ThemeScopeProbe => {
      const el = document.querySelector(args.selector);
      if (!el) {
        return {
          found: false,
          accent: '',
          accentRgb: '',
          expectedRgb: '',
          controlBackground: null,
          controlTag: null,
        };
      }
      const accent = getComputedStyle(el).getPropertyValue(args.accentVar).trim();
      const probeEl = document.createElement('span');
      probeEl.style.display = 'none';
      document.body.appendChild(probeEl);
      probeEl.style.color = accent;
      const accentRgb = getComputedStyle(probeEl).color;
      let expectedRgb = '';
      if (args.expectedAccent) {
        probeEl.style.color = args.expectedAccent;
        expectedRgb = getComputedStyle(probeEl).color;
      }
      probeEl.remove();
      const control = el.querySelector(args.controlSelector);
      return {
        found: true,
        accent,
        accentRgb,
        expectedRgb,
        controlBackground: control ? getComputedStyle(control).backgroundColor : null,
        controlTag: control ? control.tagName.toLowerCase() : null,
      };
    },
    {
      selector,
      expectedAccent: options.accent ?? null,
      accentVar,
      controlSelector: options.controlSelector ?? d.controlSelector,
    },
  );

  expect(probe.found, `Theme scope "${selector}" not found on the page`).toBe(true);
  expect(
    probe.accent.length > 0,
    `Theme scope "${selector}": ${accentVar} does not resolve (empty). ` +
      'The Astryx theme CSS is likely not loaded or not scoped.',
  ).toBe(true);
  if (options.accent) {
    expect(
      probe.accentRgb,
      `Theme scope "${selector}": ${accentVar} resolves to ${probe.accent} ` +
        `(${probe.accentRgb}), expected ${options.accent} (${probe.expectedRgb})`,
    ).toBe(probe.expectedRgb);
  }
  if (options.requireControl ?? d.requireControl) {
    expect(
      probe.controlBackground,
      `Theme scope "${selector}": no control found inside the scope to verify`,
    ).not.toBeNull();
    expect(
      probe.controlBackground !== 'rgba(0, 0, 0, 0)' && probe.controlBackground !== 'transparent',
      `Theme scope "${selector}": first control (${probe.controlTag}) has a transparent ` +
        `background (${probe.controlBackground}) — the cascade is eating the Astryx control ` +
        'paint (check CSS import order: Astryx CSS must come after Tailwind).',
    ).toBe(true);
  }
  return { accent: probe.accent, controlBackground: probe.controlBackground };
}
