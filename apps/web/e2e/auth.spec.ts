import { expect, test } from '@playwright/test';
import {
  assertRealBackendReady,
  attachRuntimeMonitors,
  gotoHydrated,
  loginViaUi,
  PHASE0_E2E_USERS,
} from './helpers/phase0-e2e';

test.describe('Fase 0 — Autenticação, Persistência de Sessão e Logout (E2E-01..E2E-03)', () => {
  test.beforeEach(async ({ page }) => {
    await assertRealBackendReady(page);
  });

  test('E2E-01: acesso anônimo a /dashboard redireciona para /login sem vazar o shell autenticado', async ({
    page,
  }) => {
    const monitor = attachRuntimeMonitors(page);

    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/login(?:\?.*)?$/, { timeout: 15_000 });

    await expect(page.getByTestId('login-submit')).toBeVisible();
    await expect(page.getByTestId('logout-button')).toHaveCount(0);
    await expect(page.getByTestId('unit-switcher')).toHaveCount(0);

    monitor.assertClean();
  });

  test('E2E-02: login inválido exibe mensagem clara na interface sem erro 500 ou exceção não tratada', async ({
    page,
  }) => {
    const monitor = attachRuntimeMonitors(page);

    await gotoHydrated(page, '/login');
    await page.locator('input[name="email"]').fill(PHASE0_E2E_USERS.adminA.email);
    await page.locator('input[name="password"]').fill('WrongPassword!E2E');

    const failedLoginPromise = page.waitForResponse(
      (res) => res.url().includes('/auth/login') && res.request().method() === 'POST',
      { timeout: 15_000 },
    );

    await page.getByTestId('login-submit').click();

    const failedLogin = await failedLoginPromise;
    expect(failedLogin.status()).toBe(401);

    const errorAlert = page.getByTestId('login-error');
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toHaveText(/credenciais inválidas/i);
    await expect(page).toHaveURL(/\/login/);

    monitor.assertClean();
  });

  test('E2E-03: login válido com adminA mantém sessão no reload (refresh real) e logout encerra sessão', async ({
    page,
  }) => {
    const monitor = attachRuntimeMonitors(page);

    await loginViaUi(page, PHASE0_E2E_USERS.adminA);
    await expect(page.getByTestId('home-greeting')).toBeVisible();

    // Reload deve restaurar sessão via cookie HttpOnly (POST /auth/refresh)
    const refreshPromise = page.waitForResponse(
      (res) => res.url().includes('/auth/refresh') && res.request().method() === 'POST',
      { timeout: 15_000 },
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    const refreshRes = await refreshPromise;
    expect(refreshRes.status()).toBe(200);

    await expect(page).toHaveURL(/\/admin/);
    await expect(page.getByTestId('logout-button')).toBeVisible({ timeout: 15_000 });

    // Logout limpa sessão no servidor e redireciona para /login
    const logoutPromise = page.waitForResponse(
      (res) => res.url().includes('/auth/logout') && res.request().method() === 'POST',
      { timeout: 15_000 },
    );
    await page.getByTestId('logout-button').click();
    const logoutRes = await logoutPromise;
    expect([200, 204]).toContain(logoutRes.status());

    await page.waitForURL(/\/login/, { timeout: 15_000 });

    // Revisitando /admin após logout deve bloquear e devolver para /login
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/login/, { timeout: 15_000 });

    monitor.assertClean();
  });
});
