import { expect, test } from '@playwright/test';
import {
  assertRealBackendReady,
  attachRuntimeMonitors,
  loginViaUi,
  PHASE0_E2E_USERS,
} from './helpers/phase0-e2e';

/** Academia única (ADR-007): sem seletor de unidade, sem tela de unidades, nome da academia no topo. */
test.describe('Academia única — sem multiunidade no painel (E2E-04, E2E-05)', () => {
  test.beforeEach(async ({ page }) => {
    await assertRealBackendReady(page);
  });

  test('E2E-04: mesmo com unidades antigas no banco (Tenant A), o painel não mostra seletor nem tela de unidades', async ({
    page,
  }) => {
    const monitor = attachRuntimeMonitors(page);
    const session = await loginViaUi(page, PHASE0_E2E_USERS.adminA);
    expect(session.user.accessibleUnits.length).toBeGreaterThan(1);

    await expect(page.getByTestId('unit-switcher')).toHaveCount(0);
    await expect(page.getByTestId('academy-name')).toHaveText(
      session.user.organization.branding.brandName || session.user.organization.name,
    );
    await expect(page.locator('aside nav a[href="/admin/unidades"]')).toHaveCount(0);
    await expect(page.getByTestId('home-greeting')).toBeVisible();
    await expect(page.getByTestId('academy-card')).toBeVisible();
    monitor.assertClean();
  });

  test('E2E-05: Tenant B (1 unidade) mantém o layout íntegro, sem seletor e sem rolagem horizontal', async ({ page }) => {
    const monitor = attachRuntimeMonitors(page);
    const session = await loginViaUi(page, PHASE0_E2E_USERS.adminB);
    expect(session.user.accessibleUnits).toHaveLength(1);

    await expect(page.getByTestId('unit-switcher')).toHaveCount(0);
    await expect(page.getByTestId('academy-card')).toBeVisible();
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);
    monitor.assertClean();
  });
});
