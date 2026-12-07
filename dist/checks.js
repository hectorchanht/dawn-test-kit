import { expect } from '@playwright/test';
import { filterPageErrors } from './errors.js';
import { parseMediaCard } from './media-card.js';
import { evaluateOverflow } from './overflow.js';
/**
 * Dawn NO STRETCH rule as a test: the document must not scroll horizontally.
 * Run it at the 360px project (createConfig's `mobile-360`) — a stretched or
 * overflowing page is a launch-blocking defect at the narrowest phone width.
 * The failure message names the elements sticking out past the viewport.
 */
export async function expectNoHorizontalOverflow(page, options = {}) {
    const tolerance = options.tolerance ?? 0;
    const measurement = await page.evaluate((tol) => {
        const innerWidth = window.innerWidth;
        const offenders = [];
        const describe = (el) => {
            let text = el.tagName.toLowerCase();
            if (el.id)
                text += `#${el.id}`;
            const classes = Array.from(el.classList).slice(0, 2);
            if (classes.length > 0)
                text += `.${classes.join('.')}`;
            return text;
        };
        for (const el of Array.from(document.querySelectorAll('body *'))) {
            if (offenders.length >= 5)
                break;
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
    }, tolerance);
    const result = evaluateOverflow(measurement, tolerance);
    expect(result.ok, result.message).toBe(true);
}
/**
 * Attach console-error + pageerror listeners to a page and collect them.
 * Pair with `collector.assertNone()` at the end of a flow — or use
 * `expectNoPageErrors(page, flow)` which does both in one call.
 */
export function watchPageErrors(page, options = {}) {
    const errors = [];
    const onConsole = (msg) => {
        if (msg.type() === 'error')
            errors.push(`console: ${msg.text()}`);
    };
    const onPageError = (err) => {
        errors.push(`pageerror: ${err.message}`);
    };
    page.on('console', onConsole);
    page.on('pageerror', onPageError);
    return {
        errors,
        assertNone() {
            const counted = filterPageErrors(errors, options.ignore);
            expect(counted, `Expected no page errors, but ${counted.length} occurred:\n${counted.join('\n')}`).toEqual([]);
        },
        detach() {
            page.off('console', onConsole);
            page.off('pageerror', onPageError);
        },
    };
}
export async function expectNoPageErrors(page, flowOrOptions, maybeOptions) {
    const flow = typeof flowOrOptions === 'function' ? flowOrOptions : reloadCurrentPage;
    const options = (typeof flowOrOptions === 'function' ? maybeOptions : flowOrOptions) ?? {};
    const collector = watchPageErrors(page, options);
    try {
        await flow(page);
    }
    finally {
        collector.detach();
    }
    collector.assertNone();
}
async function reloadCurrentPage(page) {
    if (page.url() === 'about:blank') {
        throw new Error('expectNoPageErrors(page, options) reloads the current page, but the page is on ' +
            'about:blank — navigate first (page.goto) or pass a flow: expectNoPageErrors(page, flow).');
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
export async function expectMediaCard(input) {
    const html = typeof input === 'string' ? input : await input.content();
    const result = parseMediaCard(html);
    expect(result.ok, `Link media card incomplete:\n${result.missing.map((m) => `- ${m}`).join('\n')}`).toBe(true);
    return result;
}
/**
 * Computed-style spot check for an Astryx-themed scope — the fleet waves
 * learned that a wrong CSS cascade order silently leaves Astryx controls
 * unpainted (transparent backgrounds, no error anywhere). This check makes
 * that failure loud: the scope must exist, its `--color-accent` token must
 * resolve (and match `accent` when given), and its first control must have a
 * painted (non-transparent) background.
 */
export async function expectThemeScope(page, selector, options = {}) {
    const probe = await page.evaluate((args) => {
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
        const accent = getComputedStyle(el).getPropertyValue('--color-accent').trim();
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
        const control = el.querySelector('button, input, select, textarea, [role="button"], [role="switch"]');
        return {
            found: true,
            accent,
            accentRgb,
            expectedRgb,
            controlBackground: control ? getComputedStyle(control).backgroundColor : null,
            controlTag: control ? control.tagName.toLowerCase() : null,
        };
    }, { selector, expectedAccent: options.accent ?? null });
    expect(probe.found, `Theme scope "${selector}" not found on the page`).toBe(true);
    expect(probe.accent.length > 0, `Theme scope "${selector}": --color-accent does not resolve (empty). ` +
        'The Astryx theme CSS is likely not loaded or not scoped.').toBe(true);
    if (options.accent) {
        expect(probe.accentRgb, `Theme scope "${selector}": --color-accent resolves to ${probe.accent} ` +
            `(${probe.accentRgb}), expected ${options.accent} (${probe.expectedRgb})`).toBe(probe.expectedRgb);
    }
    if (options.requireControl ?? true) {
        expect(probe.controlBackground, `Theme scope "${selector}": no control found inside the scope to verify`).not.toBeNull();
        expect(probe.controlBackground !== 'rgba(0, 0, 0, 0)' && probe.controlBackground !== 'transparent', `Theme scope "${selector}": first control (${probe.controlTag}) has a transparent ` +
            `background (${probe.controlBackground}) — the cascade is eating the Astryx control ` +
            'paint (check CSS import order: Astryx CSS must come after Tailwind).').toBe(true);
    }
    return { accent: probe.accent, controlBackground: probe.controlBackground };
}
//# sourceMappingURL=checks.js.map