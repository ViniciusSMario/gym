import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { assertRealBackendReady, attachRuntimeMonitors, loginViaUi, navigateInShell, PHASE0_E2E_USERS } from './helpers/phase0-e2e';

/**
 * Catraca e WhatsApp pelas telas, com a ponte de verdade rodando ao lado.
 * A catraca é o simulador da ponte e o WhatsApp é o transporte de teste: nada sai para fora.
 */
test.describe('Catraca e WhatsApp com o dono da academia A (E2E-30)', () => {
  test.describe.configure({ mode: 'serial' });
  const PORT = 4391;
  const suffix = Date.now().toString(36);
  const device = `Entrada ${suffix}`;
  const visitor = `Visita ${suffix}`;
  const folder = mkdtempSync(join(tmpdir(), 'shapeiro-ponte-'));
  let context: BrowserContext;
  let page: Page;
  let bridge: ChildProcess;

  test.beforeAll(async ({ browser }, testInfo) => {
    const use = testInfo.project.use;
    bridge = spawn(process.execPath, [resolve(__dirname, '../public/catraca/supineiro-catraca.mjs')], { env: { ...process.env, CATRACA_PORTA: String(PORT), CATRACA_PASTA: folder }, stdio: 'ignore' });
    context = await browser.newContext({ baseURL: use.baseURL, locale: use.locale, timezoneId: use.timezoneId, viewport: use.viewport });
    page = await context.newPage();
    await assertRealBackendReady(page);
    await loginViaUi(page, PHASE0_E2E_USERS.ownerA);
  });
  test.afterAll(async () => { bridge?.kill(); await context?.close(); rmSync(folder, { recursive: true, force: true }); });

  test('E2E-30a: cria a catraca, cola o código na ponte e ela aparece funcionando', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/checkin');
    await page.getByTestId('checkin-tab-devices').click();
    await page.getByTestId('turnstile-add').click();
    await page.getByTestId('turnstile-name').fill(device);
    await page.getByTestId('turnstile-kind-SIMULATOR').check();
    await page.getByTestId('turnstile-save').click();
    const code = await page.getByTestId('turnstile-code').inputValue();
    const local = await context.newPage();
    await local.goto(`http://localhost:${PORT}`);
    await local.locator('#k').fill(code);
    await local.getByRole('button', { name: 'Ligar', exact: true }).click();
    await expect(page.getByTestId('turnstile-linked')).toHaveAttribute('data-linked', 'true', { timeout: 20_000 });
    await local.close();
    await page.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true }).last().click();
    await expect(page.getByTestId('turnstile-card').filter({ hasText: device }).getByTestId('turnstile-state')).toHaveText(/Funcionando/, { timeout: 15_000 });
    monitor.assertClean();
  });

  test('E2E-30b: libera um visitante, que aparece na catraca e no funil', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/checkin');
    await page.getByTestId('turnstile-release-open').click();
    await page.getByTestId('turnstile-release-name').fill(visitor);
    await page.getByRole('dialog').locator('input[type=tel]').fill(`3896${String(Date.now()).slice(-7)}`);
    await page.getByTestId('turnstile-release').click();
    await expect(page.getByTestId('turnstile-released')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('turnstile-event').filter({ hasText: visitor })).toBeVisible({ timeout: 10_000 });
    await navigateInShell(page, '/admin/conversas');
    await page.getByTestId('wa-tab-funnel').click();
    await expect(page.getByTestId('funnel-VISITED').getByText(visitor)).toBeVisible({ timeout: 15_000 });
    monitor.assertClean();
  });

  test('E2E-30c: conecta o WhatsApp, conversa com o visitante e o funil leva à matrícula', async () => {
    const monitor = attachRuntimeMonitors(page);
    await page.getByTestId('wa-tab-connection').click();
    await page.getByTestId('wa-connect').click();
    await expect(page.getByTestId('wa-connection')).toHaveAttribute('data-state', 'connected', { timeout: 15_000 });
    await page.getByTestId('wa-tab-funnel').click();
    await page.getByTestId('lead-card').filter({ hasText: visitor }).getByRole('button', { name: 'Conversar' }).click();
    await page.getByTestId('wa-input').fill('Oi! Gostou da visita?');
    await page.getByTestId('wa-send').click();
    await expect(page.locator('[data-direction=OUT][data-status=DELIVERED]')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('wa-enroll').click();
    await expect(page.getByTestId('member-form').locator('input[name="fullName"]')).toHaveValue(visitor, { timeout: 15_000 });
    monitor.assertClean();
  });

  test('E2E-30d: ligar um aviso mostra antes quem recebe', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/conversas');
    await page.getByTestId('wa-tab-automations').click();
    const first = page.locator('[data-testid^="automation-switch-"]').first();
    await first.click();
    await expect(page.getByTestId('automation-preview')).toContainText(/ninguém receberia|recebe/, { timeout: 10_000 });
    await page.getByTestId('automation-save').click();
    await expect(first).toHaveAttribute('aria-checked', 'true', { timeout: 10_000 });
    await first.click();
    await expect(first).toHaveAttribute('aria-checked', 'false', { timeout: 10_000 });
    monitor.assertClean();
  });
});
