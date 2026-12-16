import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import type { LoginResponse } from '@shapeiro/contracts';
import { ptBR } from '../src/i18n';
import {
  assertRealBackendReady,
  attachRuntimeMonitors,
  E2E_API_BASE_URL,
  gotoHydrated,
  loginViaUi,
  navigateInShell,
  PHASE0_E2E_USERS,
} from './helpers/phase0-e2e';

const copy = ptBR.ops.finance;

function isoDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86_400_000);
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

/**
 * Fase 8 + ADR-025 — mensalidades e "Fechar o dia" contra API e PostgreSQL reais: sem abrir nada, vende recebendo
 * na hora, recebe uma cobrança na ficha, tira dinheiro da gaveta, fecha o dia com diferença, vê os atrasados e o Financeiro.
 */
test.describe('Fase 8 — Mensalidades e caixa (E2E-19)', () => {
  test.describe.configure({ mode: 'serial' });
  let context: BrowserContext;
  let page: Page;
  let session: LoginResponse;
  let memberId = '';
  let headers: Record<string, string> = {};
  const stamp = Date.now().toString(36);
  const planName = `Mensal Caixa ${stamp}`;
  const memberName = `Aluno Caixa ${stamp}`;

  test.beforeAll(async ({ browser }, testInfo) => {
    const use = testInfo.project.use;
    context = await browser.newContext({
      baseURL: use.baseURL, locale: use.locale, timezoneId: use.timezoneId, viewport: use.viewport,
      userAgent: use.userAgent, deviceScaleFactor: use.deviceScaleFactor,
    });
    page = await context.newPage();
    await assertRealBackendReady(page);
    session = await loginViaUi(page, PHASE0_E2E_USERS.ownerA);
    const unitId = session.user.activeUnitId ?? session.user.accessibleUnits[0]!.id;
    headers = { Authorization: `Bearer ${session.tokens.accessToken}`, 'x-unit-id': unitId };
    const plan = await page.request.post(`${E2E_API_BASE_URL}/plans`, {
      headers, data: { name: planName, slug: `caixa-${stamp}`, billingCycle: 'MONTHLY', priceCents: 15000, enrollmentFeeCents: 0 },
    });
    expect(plan.status()).toBe(201);
    const member = await page.request.post(`${E2E_API_BASE_URL}/members`, {
      headers, data: { fullName: memberName, phone: `3896${String(Date.now()).slice(-7)}` },
    });
    expect(member.status()).toBe(201);
    memberId = ((await member.json()) as { id: string }).id;
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('E2E-19a: antes de receber, "Seu dia" está vazio em Mensalidades (não há caixa para abrir)', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/mensalidades');
    // Na bateria completa a agenda já vendeu um plano hoje; aí o dia começa com esse recebimento
    await expect(page.getByTestId('cash-day-empty').or(page.getByText('Recebido hoje')).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('cash-open')).toHaveCount(0);
    monitor.assertClean();
  });

  test('E2E-19b: vende o plano recebendo na hora, em dinheiro', async () => {
    const monitor = attachRuntimeMonitors(page);
    await gotoHydrated(page, `/admin/alunos/${memberId}/plano`);
    await expect(page.getByTestId('sell-member-name')).toHaveText(memberName, { timeout: 15_000 });
    await page.getByTestId('sell-plan-option').filter({ hasText: planName }).click();
    await page.getByLabel(ptBR.ops.sell.paymentMethod).selectOption('CASH');
    await page.getByTestId('sell-next').click();
    await expect(page.getByTestId('sell-receive-now')).toBeChecked({ timeout: 15_000 });
    await page.getByTestId('sell-confirm').click();
    await expect(page.getByTestId('sell-done-payment')).toContainText('Recebido R$ 150,00', { timeout: 15_000 });
    monitor.assertClean();
  });

  test('E2E-19c: na ficha, a mensalidade aparece paga; cobrança avulsa recebida em Pix', async () => {
    const monitor = attachRuntimeMonitors(page);
    await gotoHydrated(page, `/admin/alunos/${memberId}?aba=financeiro`);
    const card = page.getByTestId('member-charges');
    await expect(card.getByTestId('member-charge-row').first()).toContainText(copy.display.PAID, { timeout: 15_000 });
    await card.getByTestId('member-charge-new').click();
    await page.getByTestId('new-charge-description').fill('Diária');
    await page.getByTestId('new-charge-amount').fill('30');
    await page.getByTestId('new-charge-save').click();
    await expect(page.getByText(copy.newCharge.created)).toBeVisible({ timeout: 15_000 });
    const row = card.getByTestId('member-charge-row').filter({ hasText: 'Diária' });
    await expect(row).toContainText(copy.display.DUE_TODAY);
    await row.click();
    const drawer = page.getByTestId('charge-drawer');
    await expect(drawer).toBeVisible();
    await page.getByTestId('charge-method').selectOption('PIX');
    await page.getByTestId('charge-receive-confirm').click();
    await expect(page.getByText(copy.drawer.received)).toBeVisible({ timeout: 15_000 });
    await expect(row).toContainText(copy.display.PAID);
    monitor.assertClean();
  });

  test('E2E-19d: fecha o dia: recebido por forma, dinheiro que deveria ter na gaveta, retirada e diferença', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/mensalidades');
    const day = page.getByTestId('cash-open-card');
    // Recebido hoje: 150 em dinheiro + 30 em Pix; na gaveta só o dinheiro (troco padrão R$ 0)
    await expect(day).toContainText('R$ 180,00', { timeout: 15_000 });
    await expect(day).toContainText('R$ 150,00');
    await expect(page.getByTestId('cash-method-PIX')).toContainText('R$ 30,00');
    await page.getByTestId('cash-movement').click();
    await page.getByTestId('movement-amount').fill('50');
    await page.getByTestId('movement-reason').fill('Depósito no banco');
    await page.getByTestId('movement-save').click();
    await expect(day).toContainText('R$ 100,00', { timeout: 15_000 });
    await page.getByTestId('cash-day').locator('summary').click();
    await expect(page.getByTestId('cash-entries')).toContainText('Depósito no banco');

    await page.getByTestId('cash-close').click();
    await page.getByTestId('close-counted').fill('95,00');
    await expect(page.getByTestId('close-difference')).toHaveText('Faltando R$ 5,00.');
    await page.getByTestId('close-confirm').click();
    await expect(page.getByText('Dia fechado. Faltando R$ 5,00.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('cash-day-empty')).toBeVisible();
    // O dono vê o fechamento com alerta em Financeiro → Fechamentos do dia
    await navigateInShell(page, '/admin/caixa');
    await expect(page.getByTestId('cash-team').getByTestId('cash-session-row').first()).toContainText(copy.cash.alert, { timeout: 15_000 });
    monitor.assertClean();
  });

  test('E2E-19e: mensalidade vencida recebida em dinheiro depois do dia fechado: abre um dia novo sozinho', async () => {
    const monitor = attachRuntimeMonitors(page);
    const overdue = await page.request.post(`${E2E_API_BASE_URL}/charges`, {
      headers, data: { memberId, description: 'Acerto atrasado', amountCents: 4500, dueDate: isoDaysAgo(3) },
    });
    expect(overdue.status()).toBe(201);
    await navigateInShell(page, '/admin/mensalidades');
    await expect(page.getByTestId('charges-tab-overdue')).toHaveAttribute('aria-selected', 'true');
    const row = page.getByTestId('charge-row').filter({ hasText: memberName });
    await expect(row).toContainText(`${copy.display.OVERDUE} há 3 dia(s)`, { timeout: 15_000 });
    await row.getByTestId('charge-open').click();
    await page.getByTestId('charge-method').selectOption('CASH');
    await page.getByTestId('charge-receive-confirm').click();
    await expect(page.getByTestId('charge-drawer')).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId('cash-open-card')).toContainText('R$ 45,00', { timeout: 15_000 });
    await page.getByTestId('charges-tab-paid').click();
    await expect(page.getByTestId('charge-row').filter({ hasText: memberName })).toHaveCount(3, { timeout: 15_000 });
    monitor.assertClean();
  });

  test('E2E-19f: Financeiro → resumo do mês mostra o recebido por forma e os fechamentos', async () => {
    const monitor = attachRuntimeMonitors(page);
    // Um atraso em aberto para o quadro de atrasados (o do E2E-19e foi recebido)
    const late = await page.request.post(`${E2E_API_BASE_URL}/charges`, {
      headers, data: { memberId, description: 'Outro acerto atrasado', amountCents: 3000, dueDate: isoDaysAgo(2) },
    });
    expect(late.status()).toBe(201);
    await navigateInShell(page, '/admin/relatorio');
    await expect(page.getByTestId('report')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('report-methods')).toContainText(ptBR.ops.payment.CASH);
    await expect(page.getByTestId('report-methods')).toContainText(ptBR.ops.payment.PIX);
    await expect(page.getByTestId('report-overdue')).not.toContainText('R$ 0,00');
    await expect(page.getByTestId('report-cash')).toContainText('-R$ 5,00');
    await expect(page.getByTestId('report-daily')).toBeVisible();
    monitor.assertClean();
  });
});
