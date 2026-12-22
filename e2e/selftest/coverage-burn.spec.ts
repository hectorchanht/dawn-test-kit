import { expect, test } from '@playwright/test';
import {
  expectMediaCard,
  expectNoHorizontalOverflow,
  expectNoPageErrors,
  expectThemeScope,
} from '@dawn-studio/test-kit';

// Coverage burn 2026-12-08: browser-side paths of the checks that the other
// self-test never reaches (the in-page offender scan, the tolerance option,
// flow failure, the theme-scope colour probe). Inline pages via setContent.
//
// `test.fail` = a KNOWN BUG, pinned. The body states the correct behaviour;
// Playwright passes it while the bug exists and turns it red the day the bug
// is fixed — then drop `test.fail`.

const shell = (css: string, body: string) =>
  `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">` +
  `<style>body{margin:0;color:rgb(0,0,0)} ${css}</style></head><body>${body}</body></html>`;

/* ------------------------------------------------------------------ */
/* expectNoHorizontalOverflow — in-page scan                           */
/* ------------------------------------------------------------------ */

test.describe('expectNoHorizontalOverflow — offender scan and tolerance', () => {
  test('names offenders as tag#id.class1.class2 (at most two classes)', async ({ page }) => {
    await page.setContent(
      shell('.w{width:3000px;height:4px}', '<div id="hero" class="w a b c"></div>'),
    );
    const err = await expectNoHorizontalOverflow(page).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('div#hero.w.a');
    expect((err as Error).message).not.toContain('div#hero.w.a.b');
  });

  test('stops naming offenders after five', async ({ page }) => {
    const rows = Array.from({ length: 8 }, (_, i) => `<p id="o${i}" class="w"></p>`).join('');
    await page.setContent(shell('.w{width:3000px;height:2px;margin:0}', rows));
    const err = (await expectNoHorizontalOverflow(page).catch((e: Error) => e)) as Error;
    for (let i = 0; i < 5; i++) expect(err.message).toContain(`p#o${i}.w`);
    expect(err.message).not.toContain('p#o5');
  });

  test('tolerance absorbs a small overflow and no more', async ({ page }, testInfo) => {
    // On mobile-360 the overflow itself goes undetected (BUG below), so the
    // tolerance boundary can only be proven on desktop.
    test.skip(testInfo.project.name === 'mobile-360', 'blocked by the mobile innerWidth BUG');
    await page.setContent(shell('.w{width:calc(100vw + 2px);height:4px}', '<div class="w"></div>'));
    await expect(expectNoHorizontalOverflow(page)).rejects.toThrow(/Horizontal overflow/);
    await expect(expectNoHorizontalOverflow(page, { tolerance: 1 })).rejects.toThrow(
      /Horizontal overflow/,
    );
    await expectNoHorizontalOverflow(page, { tolerance: 2 });
  });

  test('an element within the tolerance is not blamed for the overflow', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile-360', 'blocked by the mobile innerWidth BUG');
    await page.setContent(
      shell(
        '#near{width:calc(100vw + 2px);height:4px} #far{width:calc(100vw + 40px);height:4px}',
        '<div id="near"></div><div id="far"></div>',
      ),
    );
    const err = (await expectNoHorizontalOverflow(page, { tolerance: 2 }).catch((e: Error) => e)) as Error;
    expect(err.message).toContain('div#far');
    expect(err.message).not.toContain('div#near');
  });

  test('BUG (mobile-360): a moderate overflow is detected at the 360px project', async ({
    page,
  }, testInfo) => {
    // Pixel 7 emulation is isMobile: the layout viewport grows to fit the
    // content (down to minimum-scale), so window.innerWidth == scrollWidth for
    // any page up to 4x wide (1440px). A 500px-wide element on a 360px phone
    // passes the NO STRETCH check silently. document.documentElement.clientWidth
    // stays 360. Desktop is unaffected.
    test.fail(testInfo.project.name === 'mobile-360', 'innerWidth tracks content on isMobile');
    const width = page.viewportSize()!.width;
    await page.setContent(shell(`.w{width:${width + 40}px;height:4px}`, '<div class="w"></div>'));
    await expect(expectNoHorizontalOverflow(page)).rejects.toThrow(/Horizontal overflow/);
  });

  test('content clipped by an overflow:hidden parent does not count', async ({ page }) => {
    await page.setContent(
      shell(
        '.clip{overflow:hidden;width:100%} .w{width:3000px;height:4px}',
        '<div class="clip"><div class="w"></div></div>',
      ),
    );
    await expectNoHorizontalOverflow(page);
  });
});

/* ------------------------------------------------------------------ */
/* expectNoPageErrors — flow failure, error kinds                      */
/* ------------------------------------------------------------------ */

test.describe('expectNoPageErrors — flow failure and error kinds', () => {
  test('a flow that throws rejects with the flow error and detaches the listeners', async ({
    page,
  }) => {
    const before = page.listenerCount('console') + page.listenerCount('pageerror');
    await expect(
      expectNoPageErrors(page, async () => {
        throw new Error('flow broke');
      }),
    ).rejects.toThrow('flow broke');
    expect(page.listenerCount('console') + page.listenerCount('pageerror')).toBe(before);
  });

  test('console.warn and console.log do not count', async ({ page }) => {
    await expectNoPageErrors(page, async () => {
      await page.setContent(shell('', '<script>console.warn("w");console.log("l")</script>'));
    });
  });

  test('an unhandled promise rejection counts as a page error', async ({ page }) => {
    await expect(
      expectNoPageErrors(page, async () => {
        await page.setContent(shell('', '<script>Promise.reject(new Error("nope"))</script>'));
        await page.waitForTimeout(100);
      }),
    ).rejects.toThrow(/nope/);
  });

  test('the failure message lists each counted error', async ({ page }) => {
    const err = (await expectNoPageErrors(page, async () => {
      await page.setContent(
        shell('', '<script>console.error("first-bad");console.error("second-bad")</script>'),
      );
    }).catch((e: Error) => e)) as Error;
    expect(err.message).toContain('2 occurred');
    expect(err.message).toContain('console: first-bad');
    expect(err.message).toContain('console: second-bad');
  });
});

/* ------------------------------------------------------------------ */
/* expectMediaCard — failure message                                   */
/* ------------------------------------------------------------------ */

test.describe('expectMediaCard — failure message', () => {
  test('lists every missing item as a bullet', async () => {
    const err = (await expectMediaCard('<html><head></head></html>').catch(
      (e: Error) => e,
    )) as Error;
    expect(err.message).toMatch(/- .*og:title/);
    expect(err.message).toMatch(/- .*og:description/);
    expect(err.message).toMatch(/- .*og:image/);
    expect(err.message).toMatch(/- .*twitter:card/);
  });
});

/* ------------------------------------------------------------------ */
/* expectThemeScope — colour probe                                     */
/* ------------------------------------------------------------------ */

const scope = (accent: string, control = '<button>Save</button>') =>
  shell(
    `.s{--color-accent:${accent}} button,[role]{background:#112233}`,
    `<div class="s">${control}</div>`,
  );

test.describe('expectThemeScope — colour probe', () => {
  test('returns the resolved accent and the control background', async ({ page }) => {
    await page.setContent(scope('#00c2b8'));
    const result = await expectThemeScope(page, '.s');
    expect(result).toEqual({ accent: '#00c2b8', controlBackground: 'rgb(17, 34, 51)' });
  });

  test('role="switch" and role="button" count as controls', async ({ page }) => {
    await page.setContent(scope('#00c2b8', '<div role="switch">on</div>'));
    await expectThemeScope(page, '.s');
    await page.setContent(scope('#00c2b8', '<span role="button">go</span>'));
    await expectThemeScope(page, '.s');
  });

  test('leaves no probe element behind in the DOM', async ({ page }) => {
    await page.setContent(scope('#00c2b8'));
    const count = () => page.evaluate(() => document.body.querySelectorAll('*').length);
    const before = await count();
    await expectThemeScope(page, '.s', { accent: '#00c2b8' });
    expect(await count()).toBe(before);
  });

  test('a token reached through var() that is undefined counts as unresolved', async ({
    page,
  }) => {
    await page.setContent(scope('var(--not-defined)'));
    await expect(expectThemeScope(page, '.s')).rejects.toThrow(/does not resolve/);
  });

  test.fail('BUG: an invalid expected accent fails instead of matching anything', async ({
    page,
  }) => {
    // The probe span keeps its previous colour when given an invalid one, so
    // expectedRgb == accentRgb and the check passes for ANY accent.
    await page.setContent(scope('#00c2b8'));
    await expect(expectThemeScope(page, '.s', { accent: 'not-a-colour' })).rejects.toThrow();
  });

  test.fail('BUG: a token that is not a colour counts as unresolved', async ({ page }) => {
    // "banana" is a non-empty string, so the "resolves" check passes.
    await page.setContent(scope('banana'));
    await expect(expectThemeScope(page, '.s')).rejects.toThrow(/does not resolve/);
  });

  test.fail('BUG: a non-colour token does not match the inherited text colour', async ({
    page,
  }) => {
    // An invalid colour leaves the probe on the inherited body colour
    // (black here), so `accent: 'black'` "matches" the token "banana".
    await page.setContent(scope('banana'));
    await expect(expectThemeScope(page, '.s', { accent: 'black' })).rejects.toThrow();
  });
});
