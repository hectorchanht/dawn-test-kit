# @dawn-studio/test-kit

**[繁體中文](README.md) | [English](README.en.md)**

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
  `expectNoPageErrors(page, { ignore })` with no flow reloads the current page
  under the watcher (navigate first; on `about:blank` it throws).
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

## Options

Every option is additive: leave it unset and the check behaves exactly as
before. Every default is exported as a frozen `DEFAULT_*_OPTIONS` object that
the code itself reads, so callers read and spread it instead of re-typing
magic numbers (`{ ...DEFAULT_THEME_SCOPE_OPTIONS, accentVar: '--brand' }`).

`createConfig(options)` — defaults in `DEFAULT_CONFIG_OPTIONS`:

| option | default | why |
|---|---|---|
| `testDir` | `'./e2e'` | directory Playwright scans for specs |
| `timeout` | `30000` | per-test timeout, ms |
| `expectTimeout` | `5000` | `expect()` timeout, ms — long enough for hydration, short enough to fail fast |
| `retries` | `0` | a red test means a real look, not a re-roll |
| `reporter` | `[['list']]` | readable in a terminal and in CI logs; pass `[['html']]` etc. to change |
| `use` | `{ trace: 'on-first-retry', screenshot: 'only-on-failure' }` | merged over the defaults (a key you pass wins); a flake leaves evidence |
| `mobileDevice` | `'Pixel 7'` | device preset of the `mobile-360` project (user agent, touch, DPR) |
| `mobileViewport` | `{ width: 360, height: 800 }` | the fleet's narrowest phone width — where NO STRETCH is pinned |
| `desktopDevice` | `'Desktop Chrome'` | device preset of the `desktop` project |
| `desktopViewport` | `{ width: 1280, height: 800 }` | a standard laptop viewport |
| `projects` | — (the `mobile-360` + `desktop` pair) | replaces the generated pair entirely when set |
| `baseURL` | `process.env.BASE_URL` | beats `use.baseURL` |
| `webServer` | — | Playwright webServer block, passed through |

An unknown device name throws at config time instead of silently running on
Playwright's defaults.

`expectNoHorizontalOverflow(page, options)` — defaults in `DEFAULT_NO_HORIZONTAL_OVERFLOW_OPTIONS`:

| option | default | why |
|---|---|---|
| `tolerance` | `0` | sub-pixel rounding allowance in px; the rule itself is strict |
| `maxOffenders` | `5` | most elements named in the failure message (`0` = name none) |
| `scope` | `'body *'` | selector of the elements scanned for offenders; pass/fail is still decided by document `scrollWidth` |

`expectNoPageErrors(page, flow?, options)` / `watchPageErrors(page, options)` — defaults in `DEFAULT_PAGE_ERROR_OPTIONS`:

| option | default | why |
|---|---|---|
| `ignore` | `[]` | console/page errors matching any substring or RegExp don't count; by default every error counts |

`expectMediaCard(page or html, options)` / `parseMediaCard(html, options)` — defaults in `DEFAULT_MEDIA_CARD_OPTIONS`:

| option | default | why |
|---|---|---|
| `width` | `1200` | required `og:image:width` — the card size every platform renders large |
| `height` | `630` | required `og:image:height` |
| `requireTwitterCard` | `true` | `twitter:card` is part of the LINK MEDIA CARD rule; turn off only for a non-social surface |

`expectThemeScope(page, selector, options)` — defaults in `DEFAULT_THEME_SCOPE_OPTIONS`:

| option | default | why |
|---|---|---|
| `accent` | — | expected accent colour (any CSS colour, compared as RGB); unset = any resolved value passes |
| `accentVar` | `'--color-accent'` | the Astryx accent token read on the scope |
| `requireControl` | `true` | a scope must hold a painted control; `false` for scopes with no controls yet |
| `controlSelector` | `'button, input, select, textarea, [role="button"], [role="switch"]'` | the first match inside the scope is the control whose paint is checked |

## Config-surface release guard (`dawn-config-surface`)

The CONFIG-SURFACE rule (Playbook §E, conv-458): a published `@dawn-studio/*`
lib exposes its behaviour as options with exported defaults, documented in its
README — never hidden constants. The guard checks the **built** package (what
npm ships) and exits 1 unless:

1. the type entry (`.d.ts`, followed through re-exports) exports an options
   type — a PascalCase name ending in `Options` / `Config` / `Settings` / `Props`;
2. the runtime entry exports an option-defaults object — `DEFAULT_*_OPTIONS`
   (or `_CONFIG` / `_SETTINGS` / `_PROPS`, or `defaults*`), a plain object
   (frozen is best); data tables such as `DEFAULT_LANG_NAMES` count as
   defaults but are not key-checked;
3. the README has an `Options` / `Configuration` / `Settings` heading and names
   every key of every option-defaults object in backticks.

A lib with genuinely nothing to configure opts out in `package.json`, with a
reason: `"dawn": { "configSurface": "none — CSS tokens only, set via custom properties" }`.

Wire it into the lib's release path so nothing publishes without it:

```jsonc
// package.json of a @dawn-studio lib
"scripts": {
  "prepublishOnly": "npm run build && npm test && dawn-config-surface ."
},
"devDependencies": { "@dawn-studio/test-kit": "^0.2.0" }
```

`@playwright/test` is an optional peer: the guard needs no Playwright. Import
it without the e2e helpers via `@dawn-studio/test-kit/config-surface`
(`checkConfigSurface(dir)`, pure `evaluateConfigSurface(input)`).
Options — defaults in `DEFAULT_CONFIG_SURFACE_OPTIONS`:

| option | default |
|---|---|
| `optionsTypePattern` | a PascalCase name ending in `Options` / `Config` / `Settings` / `Props` |
| `defaultsPattern` | `DEFAULT_*`, `defaults`, `defaultsFoo` |
| `optionDefaultsPattern` | `DEFAULT_*_OPTIONS` / `_CONFIG` / `_SETTINGS` / `_PROPS`, `defaults*` |
| `readmeHeadingPattern` | an Options / Configuration / Config / Settings heading |
| `requireReadmeKeys` | `true` |
| `optOutMinReason` | `12` chars |

New-lib release checklist (config surface):

- [ ] options type exported for every configurable entry point
- [ ] defaults exported as a frozen `DEFAULT_*` object and used by the code (no second copy of a literal)
- [ ] README `## Options` table names every key, its default and why
- [ ] `dawn-config-surface .` in `prepublishOnly` (or an explicit opt-out with reason)

## Landing smoke check (`landing/`)

Static Dawn landings (`<name>.dawnstudio.app`) carry a byte-identical vendored
copy of [`landing/check-site.py`](landing/check-site.py) at `.smoke/check-site.py`
(stdlib Python, no install; a dot-dir, so the deploy gate never ships it) and
run it from [`landing/smoke.yml`](landing/smoke.yml) on push and daily. It exits non-zero when a landing is broken, against the repo tree
and the live site:

| check | fails when |
|---|---|
| `text` | rendered homepage visible text < 800 chars (headless Chrome; raw HTML fallback is reported as `renderer=raw`) |
| `goal` / `roadmap` | no END GOAL / ROADMAP section (EN or 最終目標 / 路線圖) |
| `og` | `og:image` missing, not 200 / not in the repo, or not 1200x630 |
| `lang` | no 繁中 toggle control, or no EN marker (EN control or English-variant markup) |
| `assets` | any homepage img/script/link/source asset 404s (repo: same-site files missing) |

```bash
python3 .smoke/check-site.py     # in a landing repo: repo tree + its canonical live URL
python3 landing/fleet.py ../openpaper ../openmath   # fleet pass/fail table
python3 -m unittest landing/test_check_site.py      # self-test (runs in CI)
```

Edit the canonical copy here, run the self-test, then re-vendor; a landing's
copy is checked by MD5 against this file.

## Development

```bash
npm test          # Vitest unit tests (pure parts + public API surface)
npm run check:dist  # committed dist/ == a fresh tsc build of src/
npm run build     # tsc -> dist/ (commit dist/ with the src change)
npm run test:e2e  # Playwright self-test: every helper passes on a good
                  # fixture page and FAILS on a deliberately broken one
```

`prepublishOnly` runs `check:dist`, `build`, then `test:all` (unit + e2e):
nothing publishes without the self-test proving every check can fail.

## CI and the peer range

`.github/workflows/ci.yml` runs on every push, every PR and weekly:

- **dist sync + unit** — `check:dist`, then Vitest.
- **e2e self-test** at both ends of the `@playwright/test` peer range: the
  floor in `peerDependencies` (1.40.0) and `latest`. The peer range is a
  tested contract; raise the floor if the floor job ever goes red.
- **consumers** — the fleet consumer register (below).

## Consumer register

`.github/workflows/consumers.yml` (reusable: every shared `@dawn-studio`
package calls it) and `scripts/consumers.mjs` derive, live from each repo's
`package.json`, which fleet apps import a package and at which range, and
which apps still use the underlying library directly. The job summary is the
register; it fails when an adopter's range excludes the latest published
version (drift). Without the `CONSUMERS_TOKEN` secret (a read-only PAT) it sees
public repos only, and says so.

```bash
node scripts/consumers.mjs --package @dawn-studio/test-kit --underlying @playwright/test
```

## Deploy gate (`deploy-gate/`)

The Dawn Deploy Gate lives here, one copy for the whole fleet
(Python 3.8+, stdlib only). Nothing ships without its PASS.

- **`deploy-gate/deploy_gate.py`** — gates a staged deploy set: fails (exit 1)
  on any dotfile/dot-dir, any secret-pattern file, any `*.md` not on the
  project allowlist, and (with `--live-manifest` or `--live-base`) any drift
  vs live not listed in `--ack-new`. `--stage SRC DEST` builds the set from
  SRC's git-tracked files first. Per-project config: `.deploy-gate.json`
  `{"allow_md": [], "exclude": []}` (default allowlist: empty — no md ships).
- **`.github/workflows/deploy-gate.yml`** — reusable workflow: stage → gate →
  upload the gated set as the `deploy-set` artifact. The caller's deploy job
  downloads that artifact and ships it, so only gated bytes reach production.
- **`deploy-gate/live_probe.py`** + **`fleet-leak-probe.yml`** — daily live
  check of every property in `products.json` for served never-ship files.
- Seam tests: `python3 -m unittest discover -s deploy-gate`
  (CI: `deploy-gate-selftest.yml`).

```yaml
jobs:
  gate:
    uses: hectorchanht/dawn-test-kit/.github/workflows/deploy-gate.yml@main
    with: { live-base: https://example.dawnstudio.app/ }
  deploy:
    needs: gate
    runs-on: ubuntu-latest
    steps:
      - uses: actions/download-artifact@v4
        with: { name: deploy-set, path: deploy-set }
      - run: npx --yes wrangler@4 pages deploy deploy-set --project-name example
```

Git-connected Cloudflare Pages projects (build from the repo on push) use the
same script as their build step:
`curl -fsSL https://raw.githubusercontent.com/hectorchanht/dawn-test-kit/main/deploy-gate/deploy_gate.py -o /tmp/deploy_gate.py && python3 /tmp/deploy_gate.py --stage . dist`
with build output directory `dist`.
