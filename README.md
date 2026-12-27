# @dawn-studio/test-kit

**[繁體中文](README.md) | [English](README.en.md)**

Dawn Studio 的 **e2e 標準**：一個 Playwright config factory，加上整個 fleet
的常設規則（以可重用的 check 形式提供），讓每個 Dawn app 以同一方式固定同一套規則，
不必逐個 repo 重新發明。

- **`createConfig()`**：Playwright config，永遠有兩個 project：
  `mobile-360`（360px，fleet 最窄的手機闊度）及 `desktop`。
  預設不 retry，首次 retry 時記錄 trace，`baseURL` 取自選項或
  `BASE_URL` env var，`webServer` 原樣傳遞。
- **`expectNoHorizontalOverflow(page)`**：把 NO STRETCH 規則變成測試：
  document 的 `scrollWidth` 不可超過 `innerWidth`；失敗訊息
  會列出超出 viewport 的元素。
- **`expectNoPageErrors(page, flow)`**：執行一個 flow，同時收集
  console error 及未捕捉的 page error，如有任何一項即告失敗。
  （需要手動控制時，`watchPageErrors(page)` 會傳回 collector。）
  `expectNoPageErrors(page, { ignore })` 不帶 flow 時，會在監察下重新載入目前頁面
  （須先 navigate；在 `about:blank` 上會 throw）。
- **`expectMediaCard(page | html)`**：LINK MEDIA CARD 規則：
  所提供的 HTML 必須齊備 `og:title`、`og:description`、位於 absolute URL 的
  1200x630 專用 `og:image`，以及 `twitter:card`。
- **`expectThemeScope(page, selector, { accent? })`**：針對 Astryx scope 的 computed-style
  抽查：`--color-accent` token 能夠 resolve（如有提供 `accent`，亦須相符），
  且 scope 內第一個 control 有已上色、
  非透明的背景。這正是 fleet 各 wave 曾遇到的無聲 cascade 失敗，
  現在會明確報錯。

每個 helper 都是接收 Playwright `Page` 的普通 function。沒有自訂
fixture 需要學習。

## 安裝 Install

```bash
npm i -D @dawn-studio/test-kit @playwright/test
```

`@playwright/test` 是 peer dependency：Playwright 的版本及瀏覽器由 app
自行管理（`npx playwright install chromium`）。

## 約 10 行即可採用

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

## 純 function helper

各 check 背後的 parser／判斷邏輯均已 export，供 unit test 及
工具使用：`parseMediaCard(html)`、`parseMetaTags(html)`、
`evaluateOverflow(measurement)`、`filterPageErrors(errors, ignore)`、
`isIgnoredError(text, ignore)`。

## 選項 Options

所有選項都是附加性質：不設定時，check 的行為與以往完全
相同。所有預設值均以已 freeze 的 `DEFAULT_*_OPTIONS` object export，
程式碼本身亦讀取同一份，所以呼叫者應讀取並 spread 它，而不是重新輸入
magic number（`{ ...DEFAULT_THEME_SCOPE_OPTIONS, accentVar: '--brand' }`）。

`createConfig(options)`：預設值位於 `DEFAULT_CONFIG_OPTIONS`：

| 選項 | 預設 | 原因 |
|---|---|---|
| `testDir` | `'./e2e'` | Playwright 掃描 spec 的目錄 |
| `timeout` | `30000` | 每個測試的 timeout，ms |
| `expectTimeout` | `5000` | `expect()` 的 timeout，ms；足夠等待 hydration，亦短得足以快速失敗 |
| `retries` | `0` | 測試變紅代表要認真查看，不是再擲一次骰 |
| `reporter` | `[['list']]` | 在 terminal 及 CI log 中均易讀；可傳入 `[['html']]` 等更改 |
| `use` | `{ trace: 'on-first-retry', screenshot: 'only-on-failure' }` | 與預設值合併（你傳入的 key 優先）；flake 會留下證據 |
| `mobileDevice` | `'Pixel 7'` | `mobile-360` project 的裝置 preset（user agent、touch、DPR） |
| `mobileViewport` | `{ width: 360, height: 800 }` | fleet 最窄的手機闊度，NO STRETCH 即固定於此 |
| `desktopDevice` | `'Desktop Chrome'` | `desktop` project 的裝置 preset |
| `desktopViewport` | `{ width: 1280, height: 800 }` | 標準手提電腦 viewport |
| `projects` | —（`mobile-360` + `desktop` 一對） | 設定後會完全取代自動產生的一對 |
| `baseURL` | `process.env.BASE_URL` | 優先於 `use.baseURL` |
| `webServer` | — | Playwright webServer 區塊，原樣傳遞 |

不明的裝置名稱會在 config 階段 throw，不會無聲地改用
Playwright 的預設值執行。

`expectNoHorizontalOverflow(page, options)`：預設值位於 `DEFAULT_NO_HORIZONTAL_OVERFLOW_OPTIONS`：

| 選項 | 預設 | 原因 |
|---|---|---|
| `tolerance` | `0` | sub-pixel 捨入的容許值，單位 px；規則本身是嚴格的 |
| `maxOffenders` | `5` | 失敗訊息最多列出多少個元素（`0` = 不列出） |
| `scope` | `'body *'` | 掃描違規元素時所用的 selector；是否通過仍由 document 的 `scrollWidth` 決定 |

`expectNoPageErrors(page, flow?, options)` / `watchPageErrors(page, options)`：預設值位於 `DEFAULT_PAGE_ERROR_OPTIONS`：

| 選項 | 預設 | 原因 |
|---|---|---|
| `ignore` | `[]` | 符合任何 substring 或 RegExp 的 console／page error 不計算在內；預設每個 error 都計算 |

`expectMediaCard(page or html, options)` / `parseMediaCard(html, options)`：預設值位於 `DEFAULT_MEDIA_CARD_OPTIONS`：

| 選項 | 預設 | 原因 |
|---|---|---|
| `width` | `1200` | 必須的 `og:image:width`；所有平台都會以大圖顯示的卡片尺寸 |
| `height` | `630` | 必須的 `og:image:height` |
| `requireTwitterCard` | `true` | `twitter:card` 是 LINK MEDIA CARD 規則的一部分；只在非社交介面才關閉 |

`expectThemeScope(page, selector, options)`：預設值位於 `DEFAULT_THEME_SCOPE_OPTIONS`：

| 選項 | 預設 | 原因 |
|---|---|---|
| `accent` | — | 預期的強調色（任何 CSS 顏色，以 RGB 比較）；不設定 = 任何能 resolve 的值均通過 |
| `accentVar` | `'--color-accent'` | 在 scope 上讀取的 Astryx accent token |
| `requireControl` | `true` | scope 內必須有已上色的 control；尚未有 control 的 scope 設為 `false` |
| `controlSelector` | `'button, input, select, textarea, [role="button"], [role="switch"]'` | scope 內第一個符合者，即為檢查上色的 control |

## Config-surface 發佈守衛（`dawn-config-surface`）

CONFIG-SURFACE 規則（Playbook §E，conv-458）：已發佈的 `@dawn-studio/*`
lib 須把行為開放為選項，並 export 預設值，同時記錄於其
README；絕不使用隱藏常數。此守衛檢查 **build 後**的 package（即
npm 實際發佈的內容），除非符合以下各項，否則 exit 1：

1. type 入口（`.d.ts`，沿 re-export 追蹤）export 一個選項
   type：以 `Options` / `Config` / `Settings` / `Props` 結尾的 PascalCase 名稱；
2. runtime 入口 export 一個選項預設值 object：`DEFAULT_*_OPTIONS`
   （或 `_CONFIG` / `_SETTINGS` / `_PROPS`，或 `defaults*`），屬 plain object
   （最好已 freeze）；`DEFAULT_LANG_NAMES` 之類的資料表也算作
   預設值，但不會檢查 key；
3. README 有 `Options` / `Configuration` / `Settings` 標題，並以 backtick 列出
   每個選項預設值 object 的所有 key。

確實沒有任何可設定項目的 lib，可在 `package.json` 選擇退出，並附上
理由：`"dawn": { "configSurface": "none — CSS tokens only, set via custom properties" }`。

把它接入 lib 的發佈流程，令任何內容都不能繞過它發佈：

```jsonc
// package.json of a @dawn-studio lib
"scripts": {
  "prepublishOnly": "npm run build && npm test && dawn-config-surface ."
},
"devDependencies": { "@dawn-studio/test-kit": "^0.2.0" }
```

`@playwright/test` 是 optional peer：此守衛不需要 Playwright。可經
`@dawn-studio/test-kit/config-surface` 單獨 import，不帶 e2e helper
（`checkConfigSurface(dir)`，以及純 function `evaluateConfigSurface(input)`）。
選項的預設值位於 `DEFAULT_CONFIG_SURFACE_OPTIONS`：

| 選項 | 預設 |
|---|---|
| `optionsTypePattern` | 以 `Options` / `Config` / `Settings` / `Props` 結尾的 PascalCase 名稱 |
| `defaultsPattern` | `DEFAULT_*`、`defaults`、`defaultsFoo` |
| `optionDefaultsPattern` | `DEFAULT_*_OPTIONS` / `_CONFIG` / `_SETTINGS` / `_PROPS`、`defaults*` |
| `readmeHeadingPattern` | Options / Configuration / Config / Settings 標題 |
| `requireReadmeKeys` | `true` |
| `optOutMinReason` | `12` 個字元 |

新 lib 發佈 checklist（config surface）：

- [ ] 每個可設定的 entry point 均已 export 選項 type
- [ ] 預設值以已 freeze 的 `DEFAULT_*` object export，並由程式碼使用（字面值沒有第二份）
- [ ] README 的 `## Options` 表列出每個 key、其預設值及原因
- [ ] `prepublishOnly` 內有 `dawn-config-surface .`（或附理由明確退出）

## Landing smoke check（`landing/`）

靜態 Dawn landing（`<name>.dawnstudio.app`）在 `.smoke/check-site.py` 帶有
[`landing/check-site.py`](landing/check-site.py) 的 byte-identical vendored 副本
（只用 stdlib Python，不需安裝；屬 dot-dir，所以 deploy gate 永不發佈它），並
由 [`landing/smoke.yml`](landing/smoke.yml) 在 push 時及每日執行。它會同時對照 repo tree
及線上網站；landing 損壞時以非零值 exit：

| check | 何時失敗 |
|---|---|
| `text` | render 後的主頁可見文字 < 800 字元（headless Chrome；fallback 至 raw HTML 時會報告為 `renderer=raw`） |
| `goal` / `roadmap` | 沒有 END GOAL / ROADMAP 一節（EN 或 最終目標 / 路線圖） |
| `og` | 缺少 `og:image`、不是 200／不在 repo 內，或尺寸不是 1200x630 |
| `lang` | 沒有 繁中 切換 control，或沒有 EN 標記（EN control 或英文版本 markup） |
| `assets` | 主頁任何 img/script/link/source asset 為 404（repo：缺少同站檔案） |

```bash
python3 .smoke/check-site.py     # in a landing repo: repo tree + its canonical live URL
python3 landing/fleet.py ../openpaper ../openmath   # fleet pass/fail table
python3 -m unittest landing/test_check_site.py      # self-test (runs in CI)
```

在此編輯正本，執行 self-test，然後重新 vendor；landing 的
副本會以 MD5 與此檔案核對。

## 開發

```bash
npm test          # Vitest unit tests (pure parts + public API surface)
npm run check:dist  # committed dist/ == a fresh tsc build of src/
npm run build     # tsc -> dist/ (commit dist/ with the src change)
npm run test:e2e  # Playwright self-test: every helper passes on a good
                  # fixture page and FAILS on a deliberately broken one
```

`prepublishOnly` 依次執行 `check:dist`、`build`，然後 `test:all`（unit + e2e）：
self-test 未證明每個 check 都能夠失敗之前，任何內容都不會發佈。

## CI 與 peer range

`.github/workflows/ci.yml` 在每次 push、每個 PR 及每週執行：

- **dist sync + unit**：`check:dist`，然後 Vitest。
- **e2e self-test**，在 `@playwright/test` peer range 的兩端執行：
  `peerDependencies` 的下限（1.40.0）及 `latest`。Peer range 是
  經測試的 contract；若下限 job 變紅，便提高下限。
- **consumers**：fleet 使用者登記冊（見下文）。

## 使用者登記冊

`.github/workflows/consumers.yml`（可重用：每個共用的 `@dawn-studio`
package 都會呼叫它）及 `scripts/consumers.mjs` 會即時從各 repo 的
`package.json` 得出：哪些 fleet app import 了某個 package、使用哪個 range，以及
哪些 app 仍直接使用底層 library。Job summary 就是
登記冊；若採用者的 range 不包含最新發佈版本
（drift），它便會失敗。沒有 `CONSUMERS_TOKEN` secret（唯讀 PAT）時，它只能看到
public repo，並會如實說明。

```bash
node scripts/consumers.mjs --package @dawn-studio/test-kit --underlying @playwright/test
```

## Deploy gate（`deploy-gate/`）

Dawn Deploy Gate 位於此處，整個 fleet 共用一份
（Python 3.8+，只用 stdlib）。未得到它的 PASS，一律不得發佈。

- **`deploy-gate/deploy_gate.py`**：為已 stage 的 deploy set 把關：遇到以下任何一項即失敗（exit 1）：
  任何 dotfile／dot-dir、任何符合 secret pattern 的檔案、任何不在
  project allowlist 的 `*.md`，以及（配合 `--live-manifest` 或 `--live-base` 時）任何
  與線上版本不符、又未列於 `--ack-new` 的 drift。`--stage SRC DEST` 會先以
  SRC 中由 git 追蹤的檔案建立 set。各 project 的設定：`.deploy-gate.json`
  `{"allow_md": [], "exclude": []}`（預設 allowlist 為空，即不發佈任何 md）。
- **`.github/workflows/deploy-gate.yml`**：可重用 workflow：stage → gate →
  把通過 gate 的 set 上載為 `deploy-set` artifact。呼叫者的 deploy job
  下載該 artifact 並發佈，所以只有通過 gate 的 byte 會到達 production。
- **`deploy-gate/live_probe.py`** + **`fleet-leak-probe.yml`**：每日對
  `products.json` 內每個網站作線上檢查，找出不應發佈卻被提供的檔案。
- Seam 測試：`python3 -m unittest discover -s deploy-gate`
  （CI：`deploy-gate-selftest.yml`）。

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

與 git 連接的 Cloudflare Pages project（push 時從 repo build）以同一
script 作為 build step：
`curl -fsSL https://raw.githubusercontent.com/hectorchanht/dawn-test-kit/main/deploy-gate/deploy_gate.py -o /tmp/deploy_gate.py && python3 /tmp/deploy_gate.py --stage . dist`
build output 目錄為 `dist`。
