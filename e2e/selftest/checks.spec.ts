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
