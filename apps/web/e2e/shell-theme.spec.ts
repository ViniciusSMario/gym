import { expect, test } from '@playwright/test';
import {
  assertRealBackendReady,
  attachRuntimeMonitors,
  loginViaUi,
  PHASE0_E2E_USERS,
} from './helpers/phase0-e2e';

test.describe('Fase 0 — Tema Claro/Escuro e Responsividade (E2E-06)', () => {
  test.beforeEach(async ({ page }) => {
    await assertRealBackendReady(page);
  });

  test('E2E-06: alternância claro/escuro aplica tokens Rito, persiste após reload e mantém desktop/mobile sem overflow', async ({
    page,
  }) => {
    const monitor = attachRuntimeMonitors(page);

    await loginViaUi(page, PHASE0_E2E_USERS.adminA);

    const themeSwitch = page.getByTestId('theme-switch');
    await expect(themeSwitch).toBeVisible();

    const initialTheme = await page.evaluate(
      () => document.documentElement.getAttribute('data-theme') || 'light',
    );
    const targetTheme = initialTheme === 'dark' ? 'light' : 'dark';

    await themeSwitch.click();

    await expect(page.locator('html')).toHaveAttribute('data-theme', targetTheme);
    await expect(themeSwitch).toHaveAttribute(
      'aria-checked',
      targetTheme === 'dark' ? 'true' : 'false',
    );

    const themeSnapshot = await page.evaluate(() => ({
      stored: window.localStorage.getItem('shapeiro.theme'),
      hasDarkClass: document.documentElement.classList.contains('tema-escuro'),
      paperBg: window.getComputedStyle(document.body).backgroundColor,
    }));

    expect(themeSnapshot.stored).toBe(targetTheme);
    expect(themeSnapshot.hasDarkClass).toBe(targetTheme === 'dark');
    expect(themeSnapshot.paperBg).toBe(
      targetTheme === 'dark' ? 'rgb(11, 13, 18)' : 'rgb(245, 245, 243)',
    );

    // Recarrega e confirma persistência do tema escolhido
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('logout-button')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('html')).toHaveAttribute('data-theme', targetTheme);

    // Desktop 1440x900 sem overflow horizontal
    await page.setViewportSize({ width: 1440, height: 900 });
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(desktopOverflow).toBe(false);

    // Mobile 390x844 sem overflow horizontal
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(mobileOverflow).toBe(false);

    monitor.assertClean();
  });
});
