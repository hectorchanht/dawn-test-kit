# @dawn-studio/test-kit

The Dawn Studio **e2e standard**: one Playwright config factory plus the
fleet's standing rules as reusable checks, so every Dawn app pins the same
rules the same way instead of re-inventing them per repo.

- **`createConfig()`** — Playwright config with two projects, always:
  `mobile-360` (360px, the fleet's narrowest phone width) and `desktop`.
  Retries off by default, trace on first retry, `baseURL` from options or
  the `BASE_URL` env var, `webServer` passed through.
- **`expectNoHorizontalOverflow(page)`** — the NO STRETCH rule as a test:
  document `scrollWidth` must not exceed `innerWidth`; the failure message
  names the elements sticking out past the viewport.
- **`expectNoPageErrors(page, flow)`** — runs a flow while collecting
  console errors and uncaught page errors, then fails if any occurred.
  (`watchPageErrors(page)` returns a collector when you need manual control.)
- **`expectMediaCard(page | html)`** — the LINK MEDIA CARD rule:
  `og:title`, `og:description`, a dedicated 1200x630 `og:image` at an
  absolute URL, and `twitter:card` must all be present in the served HTML.
- **`expectThemeScope(page, selector, { accent? })`** — computed-style spot
  check for Astryx scopes: the `--color-accent` token resolves (and matches
  `accent` when given) and the first control inside the scope has a painted,
  non-transparent background — the silent cascade failure the fleet waves
  hit, made loud.

Every helper is a plain function taking a Playwright `Page`. No custom
fixtures to learn.

## Install

```bash
npm i -D @dawn-studio/test-kit @playwright/test
```

`@playwright/test` is a peer dependency — the app owns its Playwright
version and browsers (`npx playwright install chromium`).

## Adopt in ~10 lines

```ts
// playwright.config.ts
import { createConfig } from '@dawn-studio/test-kit';

export default createConfig({
  webServer: { command: 'npm run build && npm run preview', port: 4173 },
});
```

```ts
// e2e/home.spec.ts
import { test } from '@playwright/test';
import {
  expectMediaCard,
  expectNoHorizontalOverflow,
  expectNoPageErrors,
  expectThemeScope,
} from '@dawn-studio/test-kit';

test('home page holds the Dawn rules', async ({ page }) => {
  await expectNoPageErrors(page, async () => {
    await page.goto('/');
  });
  await expectNoHorizontalOverflow(page); // pinned at 360px by the mobile-360 project
  await expectMediaCard(page);
  await expectThemeScope(page, '[data-astryx-theme]', { accent: '#00c2b8' });
});
```

## Pure helpers

The parsers/decisions behind the checks are exported for unit tests and
tooling: `parseMediaCard(html)`, `parseMetaTags(html)`,
`evaluateOverflow(measurement)`, `filterPageErrors(errors, ignore)`,
`isIgnoredError(text, ignore)`.

Options worth knowing:

- `expectNoHorizontalOverflow(page, { tolerance })` — sub-pixel rounding
  allowance in px (default 0; the rule is strict).
- `expectNoPageErrors(page, flow, { ignore })` / `watchPageErrors(page, { ignore })`
  — ignore console/page errors matching a substring or RegExp.
- `expectThemeScope(page, selector, { requireControl: false })` — skip the
  painted-control requirement for scopes with no controls yet.

## Development

```bash
npm test        # Vitest unit tests (pure parts)
npm run build   # tsc -> dist/
npm run test:e2e  # Playwright self-test: every helper passes on a good
                  # fixture page and FAILS on a deliberately broken one
```
