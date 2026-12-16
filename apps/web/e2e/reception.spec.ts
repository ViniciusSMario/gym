import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { ptBR } from '../src/i18n';
import {
  assertRealBackendReady,
  attachRuntimeMonitors,
  loginViaUi,
  navigateInShell,
  PHASE0_E2E_USERS,
} from './helpers/phase0-e2e';

/**
 * Fase 1 — recepção de ponta a ponta contra API e PostgreSQL reais (sem mocks):
 * plano → cadastro do aluno → venda em 4 passos → check-in → regra alterada com histórico.
 * Os dados ficam na academia A de fixture, removida pelo executor ao final.
 */
test.describe('Fase 1 — Recepção com o dono da academia A (E2E-12)', () => {
  test.describe.configure({ mode: 'serial' });
  let context: BrowserContext;
  let page: Page;
  const suffix = Date.now().toString(36);
  const planName = `Mensal E2E ${suffix}`;
  const memberName = `Aluno E2E ${suffix}`;
  let memberUrl = '';

  test.beforeAll(async ({ browser }, testInfo) => {
    const use = testInfo.project.use;
    context = await browser.newContext({
      baseURL: use.baseURL, locale: use.locale, timezoneId: use.timezoneId, viewport: use.viewport,
      userAgent: use.userAgent, deviceScaleFactor: use.deviceScaleFactor,
    });
    page = await context.newPage();
    await assertRealBackendReady(page);
    await loginViaUi(page, PHASE0_E2E_USERS.ownerA);
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('E2E-12a: cria um plano', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/planos');
    await page.getByTestId('open-create-plan').click();
    const drawer = page.getByRole('dialog');
    await drawer.locator('input[name="name"]').fill(planName);
    await drawer.locator('input[name="price"]').fill('99,90');
    await drawer.locator('input[name="fee"]').fill('0');
    await drawer.getByTestId('plan-form-submit').click();
    await expect(page.getByTestId('plans-table').getByText(planName)).toBeVisible({ timeout: 15_000 });
    monitor.assertClean();
  });

  test('E2E-12b: cadastra o aluno e cai na ficha com status calculado', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/alunos');
    await page.getByTestId('open-create-member').click();
    const drawer = page.getByTestId('member-form');
    await drawer.locator('input[name="fullName"]').fill(memberName);
    await drawer.locator('input[name="phone"]').fill(`3897${String(Date.now()).slice(-7)}`);
    await page.getByTestId('member-save-without-plan').click();
    await page.waitForURL(/\/admin\/alunos\/(?!novo$)[^/]+$/, { timeout: 15_000 });
    memberUrl = new URL(page.url()).pathname;
    await expect(page.getByTestId('member-name')).toHaveText(memberName);
    await expect(page.getByTestId('member-status')).toBeVisible();
    monitor.assertClean();
  });

  test('E2E-12c: vende o plano em 4 passos e a ficha mostra o aluno ativo', async () => {
    const monitor = attachRuntimeMonitors(page);
    await page.getByTestId('member-sell').click();
    await page.waitForURL(/\/admin\/alunos\/[^/]+\/plano/, { timeout: 15_000 });
    await expect(page.getByTestId('sell-member-name')).toHaveText(memberName, { timeout: 15_000 });
    await page.getByTestId('sell-plan-option').filter({ hasText: planName }).click();
    await page.getByTestId('sell-next').click();
    await expect(page.getByTestId('sell-total')).toHaveText(/99,90/);
    await page.getByTestId('sell-confirm').click();
    await expect(page.getByTestId('sell-done')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('sell-done')).toContainText(ptBR.ops.sell.doneActive);

    await page.getByRole('button', { name: ptBR.ops.sell.openMember }).click();
    await page.waitForURL(new RegExp(`${memberUrl}$`), { timeout: 15_000 });
    await expect(page.getByTestId('member-status')).toHaveText(ptBR.ops.status.ACTIVE);
    await page.getByTestId('member-tab-financeiro').click();
    await expect(page.getByTestId('subscription-row').filter({ hasText: planName })).toBeVisible();
    monitor.assertClean();
  });

  test('E2E-12c2: aluno novo já entra no plano num fluxo só (dados → plano → pagamento)', async () => {
    const monitor = attachRuntimeMonitors(page);
    const newcomer = `Novo E2E ${suffix}`;
    await navigateInShell(page, '/admin/alunos');
    await page.getByTestId('open-create-member').click();
    const form = page.getByTestId('member-form');
    await form.locator('input[name="fullName"]').fill(newcomer);
    await form.locator('input[name="phone"]').fill(`3896${String(Date.now()).slice(-7)}`);
    await page.getByTestId('member-form-submit').click();
    await expect(page.getByTestId('sell-member-name')).toHaveText(newcomer, { timeout: 15_000 });
    await page.getByTestId('sell-plan-option').filter({ hasText: planName }).click();
    await page.getByTestId('sell-next').click();
    await page.getByTestId('sell-confirm').click();
    await expect(page.getByTestId('sell-done')).toContainText(ptBR.ops.sell.doneActive, { timeout: 15_000 });
    monitor.assertClean();
  });

  test('E2E-12c3: chat da equipe envia, mostra e apaga o próprio recado', async () => {
    const monitor = attachRuntimeMonitors(page);
    const text = `Recado E2E ${suffix}`;
    await navigateInShell(page, '/admin/equipe');
    await page.getByTestId('chat-input').fill(text);
    await page.getByTestId('chat-input').press('Enter');
    const bubble = page.getByTestId('chat-message').filter({ hasText: text });
    await expect(bubble).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('chat-input')).toHaveValue('');
    await bubble.hover();
    await bubble.getByRole('button', { name: ptBR.ops.chat.remove }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: ptBR.ops.chat.removeConfirm }).click();
    await expect(bubble).toHaveCount(0, { timeout: 15_000 });
    monitor.assertClean();
  });

  test('E2E-12d: check-in libera e registra a entrada', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/checkin');
    await page.getByTestId('checkin-search').fill(memberName);
    await page.getByTestId('checkin-result').filter({ hasText: memberName }).click();
    await expect(page.getByTestId('checkin-decision')).toContainText(ptBR.ops.checkin.allowed, { timeout: 15_000 });
    await page.getByTestId('checkin-register').click();
    await expect(page.getByTestId('checkin-registered')).toBeVisible({ timeout: 15_000 });
    monitor.assertClean();
  });

  test('E2E-12e: dono altera uma regra e a mudança entra no histórico', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/regras');
    const rule = page.getByTestId('rule-accessGraceDays');
    const field = rule.getByRole('textbox');
    await field.fill('7');
    await page.getByTestId('rules-save').click();
    await expect(page.getByText(ptBR.ops.rules.saved)).toBeVisible({ timeout: 15_000 });
    await expect(field).toHaveValue('7');
    await expect(page.getByTestId('rules-history')).toContainText('Dias de tolerância');
    monitor.assertClean();
  });
});
