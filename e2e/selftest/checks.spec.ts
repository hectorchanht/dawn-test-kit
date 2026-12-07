import { expect, test } from '@playwright/test';
import {
  expectMediaCard,
  expectNoHorizontalOverflow,
  expectNoPageErrors,
  expectThemeScope,
} from '@dawn-studio/test-kit';

// Every helper is proven both ways: it passes on the good fixture and FAILS
// on a deliberately broken one. A check that can't fail is not a check.

test.describe('expectNoHorizontalOverflow', () => {
  test('passes on the good page', async ({ page }) => {
    await page.goto('/good.html');
    await expectNoHorizontalOverflow(page);
  });

  test('FAILS on the overflow page', async ({ page }) => {
    await page.goto('/overflow.html');
    await expect(expectNoHorizontalOverflow(page)).rejects.toThrow(/Horizontal overflow/);
  });
});

test.describe('expectNoPageErrors', () => {
  test('passes on the good page', async ({ page }) => {
    await expectNoPageErrors(page, async () => {
      await page.goto('/good.html');
    });
  });

  test('FAILS on the error page', async ({ page }) => {
    await expect(
      expectNoPageErrors(page, async () => {
        await page.goto('/error.html');
        await page.waitForTimeout(150);
      }),
    ).rejects.toThrow(/no page errors/);
  });
});

test.describe('expectMediaCard', () => {
  test('passes on the good page', async ({ page }) => {
    await page.goto('/good.html');
    const card = await expectMediaCard(page);
    expect(card.values.title).toBe('Good Fixture');
  });

  test('passes on a raw HTML string', async ({ page }) => {
    await page.goto('/good.html');
    await expectMediaCard(await page.content());
  });

  test('FAILS on the no-card page', async ({ page }) => {
    await page.goto('/no-card.html');
    await expect(expectMediaCard(page)).rejects.toThrow(/Link media card incomplete/);
  });
});

test.describe('expectThemeScope', () => {
  test('passes on the good page, accent matched', async ({ page }) => {
    await page.goto('/good.html');
    const scope = await expectThemeScope(page, '[data-astryx-theme]', { accent: '#00c2b8' });
    expect(scope.controlBackground).not.toBe('rgba(0, 0, 0, 0)');
  });

  test('FAILS when the scope has no accent token', async ({ page }) => {
    await page.goto('/scope-no-accent.html');
    await expect(expectThemeScope(page, '[data-astryx-theme]')).rejects.toThrow(
      /--color-accent does not resolve/,
    );
  });

  test('FAILS when the control background is transparent', async ({ page }) => {
    await page.goto('/scope-transparent.html');
    await expect(expectThemeScope(page, '[data-astryx-theme]')).rejects.toThrow(
      /transparent\s+background/,
    );
  });
});

// G2: the accent comparison, the missing-scope branch and requireControl are
// each proven to fail — a broken RGB normalisation that made every accent
// compare equal would turn these red.
test.describe('expectThemeScope — every failure branch', () => {
  test('FAILS when the accent does not match', async ({ page }) => {
    await page.goto('/good.html');
    await expect(
      expectThemeScope(page, '[data-astryx-theme]', { accent: '#ff0000' }),
    ).rejects.toThrow(/expected #ff0000/);
  });

  test('accent match is colour-equal, not string-equal', async ({ page }) => {
    await page.goto('/good.html');
    await expectThemeScope(page, '[data-astryx-theme]', { accent: '#00C2B8' });
    await expectThemeScope(page, '[data-astryx-theme]', { accent: 'rgb(0, 194, 184)' });
  });

  test('FAILS when the scope selector matches nothing', async ({ page }) => {
    await page.goto('/good.html');
    await expect(expectThemeScope(page, '[data-no-such-scope]')).rejects.toThrow(
      /Theme scope "\[data-no-such-scope\]" not found/,
    );
  });

  test('FAILS when the scope has no control (requireControl default true)', async ({ page }) => {
    await page.goto('/scope-no-control.html');
    await expect(expectThemeScope(page, '[data-astryx-theme]')).rejects.toThrow(
      /no control found inside the scope/,
    );
  });

  test('requireControl: false passes a control-less scope and still checks the accent', async ({
    page,
  }) => {
    await page.goto('/scope-no-control.html');
    const scope = await expectThemeScope(page, '[data-astryx-theme]', {
      requireControl: false,
      accent: '#00c2b8',
    });
    expect(scope.controlBackground).toBeNull();
    await expect(
      expectThemeScope(page, '[data-astryx-theme]', { requireControl: false, accent: '#ff0000' }),
    ).rejects.toThrow(/expected #ff0000/);
  });
});

// G6: the no-flow overload `expectNoPageErrors(page, options)` reloads the
// current page under the watcher, and `ignore` works through the Page helper.
test.describe('expectNoPageErrors — no-flow overload and ignore', () => {
  test('no-flow passes on the good page', async ({ page }) => {
    await page.goto('/good.html');
    await expectNoPageErrors(page);
  });

  test('no-flow FAILS on the error page (it reloads under the watcher)', async ({ page }) => {
    await page.goto('/error.html');
    await expect(expectNoPageErrors(page)).rejects.toThrow(/no page errors/);
  });

  test('no-flow + ignore covering every error passes', async ({ page }) => {
    await page.goto('/error.html');
    await expectNoPageErrors(page, { ignore: ['fixture console error', /fixture page error/] });
  });

  test('no-flow + ignore covering only one error still FAILS on the other', async ({ page }) => {
    await page.goto('/error.html');
    await expect(
      expectNoPageErrors(page, { ignore: ['fixture console error'] }),
    ).rejects.toThrow(/pageerror: fixture page error/);
  });

  test('flow + ignore passes through the third argument', async ({ page }) => {
    await expectNoPageErrors(
      page,
      async () => {
        await page.goto('/error.html');
      },
      { ignore: ['fixture console error', 'fixture page error'] },
    );
  });

  test('no-flow on about:blank throws instead of passing vacuously', async ({ page }) => {
    await expect(expectNoPageErrors(page)).rejects.toThrow(/navigate first/);
  });
});
