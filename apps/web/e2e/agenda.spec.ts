import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { BOOKING_PROBLEM_MESSAGES } from '@shapeiro/contracts';
import { ptBR } from '../src/i18n';
import { fillTemplate } from '../src/lib/i18n-format';
import {
  assertRealBackendReady,
  attachRuntimeMonitors,
  gotoHydrated,
  loginViaUi,
  navigateInShell,
  PHASE0_E2E_USERS,
} from './helpers/phase0-e2e';

const copy = ptBR.ops.agenda;
const TZ = 'America/Sao_Paulo';
const isoIn = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/**
 * Agenda de aulas contra API e PostgreSQL reais: especialidade e CREF no cadastro da equipe,
 * modalidade, aula na grade, reserva recusada sem plano e aceita com plano, e aula cancelada.
 */
test.describe('Agenda de aulas com o dono da academia A (E2E-20)', () => {
  test.describe.configure({ mode: 'serial' });
  let context: BrowserContext;
  let page: Page;
  const run = Date.now().toString(36);
  const modalityName = `CrossFit ${run}`;
  const memberName = `Aluna Agenda ${run}`;
  const planName = `Plano Agenda ${run}`;
  const tomorrow = isoIn(new Date(Date.now() + 86_400_000));
  const tomorrowWeekday = new Date(`${tomorrow}T12:00:00Z`).getUTCDay();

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

  /** A aula de amanhã no calendário (a semana vira no domingo). */
  async function openTomorrowClass() {
    await navigateInShell(page, '/admin/agenda');
    if (tomorrowWeekday === 1) await page.getByRole('button', { name: copy.nextWeek }).click();
    const block = page.getByTestId('agenda-grid').getByTestId('agenda-class').filter({ hasText: modalityName });
    await expect(block).toBeVisible({ timeout: 15_000 });
    await block.click();
    await expect(page.getByTestId('occurrence-drawer')).toBeVisible({ timeout: 15_000 });
  }

  test('E2E-20a: equipe — o dono marca que dá aula de CrossFit e informa o CREF', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/usuarios');
    await page.getByRole('button', { name: fillTemplate(ptBR.admin.users.editAria, { name: 'Dono Tenant A' }) }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByTestId('specialty-CROSSFIT').click();
    await expect(drawer.getByTestId('specialty-CROSSFIT')).toHaveAttribute('aria-pressed', 'true');
    await drawer.getByTestId('user-cref').fill('12345 g/sp');
    await drawer.getByTestId('user-cref').blur();
    await expect(drawer.getByTestId('user-cref')).toHaveValue('012345-G/SP');
    await drawer.getByTestId('user-form-submit').click();
    const row = page.getByTestId('users-table').getByRole('row').filter({ hasText: 'Dono Tenant A' });
    await expect(row.getByTestId('user-specialty-chips')).toContainText('CrossFit', { timeout: 15_000 });
    await expect(row.getByTestId('user-specialty-chips')).toContainText('CREF 012345-G/SP');
    monitor.assertClean();
  });

  test('E2E-20b: modalidade e aula na grade com professor habilitado', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/agenda');
    await page.getByTestId('agenda-modalities').click();
    const drawer = page.getByRole('dialog');
    await drawer.getByTestId('modality-name').fill(modalityName);
    await drawer.getByTestId('modality-category').selectOption('CROSSFIT');
    await drawer.getByTestId('modality-add').click();
    await expect(drawer.getByTestId('modality-row').filter({ hasText: modalityName })).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape');

    await page.getByTestId('agenda-new-class').click();
    const form = page.getByRole('dialog');
    await form.getByTestId('schedule-modality').selectOption({ label: `${modalityName} · CrossFit` });
    await form.getByTestId('schedule-instructor').selectOption({ label: 'Dono Tenant A' });
    await form.getByTestId(`schedule-day-${tomorrowWeekday}`).click();
    await form.getByTestId('schedule-start').fill('07:00');
    await form.getByTestId('schedule-capacity').fill('2');
    await form.getByTestId('schedule-room').fill('Box');
    await form.getByTestId('schedule-save').click();
    await expect(page.getByTestId('schedule-form')).toBeHidden({ timeout: 15_000 });

    // Seleção de dia na grade (tipo Excel): clicar na coluna destaca o dia e limpa ao clicar de novo
    const dayHeaders = page.getByTestId('agenda-grid').locator('[data-testid^="agenda-day-"]');
    await dayHeaders.nth(2).click();
    await expect(dayHeaders.nth(2)).toHaveAttribute('aria-pressed', 'true');
    await dayHeaders.nth(2).click();
    await expect(dayHeaders.nth(2)).toHaveAttribute('aria-pressed', 'false');
    monitor.assertClean();
  });

  test('E2E-20c: reserva — sem plano é recusada com o motivo; com plano entra na lista', async () => {
    test.setTimeout(90_000);
    // Plano livre (sem modalidade vinculada) e aluna nova, pelas telas de sempre
    await navigateInShell(page, '/admin/planos');
    await page.getByTestId('open-create-plan').click();
    let drawer = page.getByRole('dialog');
    await drawer.locator('input[name="name"]').fill(planName);
    await drawer.locator('input[name="price"]').fill('120');
    await drawer.locator('input[name="fee"]').fill('0');
    await drawer.getByTestId('plan-form-submit').click();
    await expect(page.getByTestId('plans-table').getByText(planName)).toBeVisible({ timeout: 15_000 });
    await navigateInShell(page, '/admin/alunos');
    await page.getByTestId('open-create-member').click();
    drawer = page.getByTestId('member-form');
    await drawer.locator('input[name="fullName"]').fill(memberName);
    await drawer.locator('input[name="phone"]').fill(`3897${String(Date.now()).slice(-7)}`);
    await page.getByTestId('member-save-without-plan').click();
    await page.waitForURL(/\/admin\/alunos\/(?!novo$)[^/]+$/, { timeout: 15_000 });
    const memberUrl = new URL(page.url()).pathname;

    const monitor = attachRuntimeMonitors(page, { expectedHttpErrors: [409] });
    await openTomorrowClass();
    await page.getByTestId('book-search').fill(memberName);
    await page.getByTestId('book-pick').filter({ hasText: memberName }).click();
    await expect(page.getByTestId('occurrence-error')).toHaveText(BOOKING_PROBLEM_MESSAGES.NO_PLAN, { timeout: 15_000 });
    monitor.assertClean();

    const sale = attachRuntimeMonitors(page);
    await gotoHydrated(page, memberUrl);
    await page.getByTestId('member-sell').click();
    await page.waitForURL(/\/admin\/alunos\/[^/]+\/plano/, { timeout: 15_000 });
    await page.getByTestId('sell-plan-option').filter({ hasText: planName }).click();
    await page.getByTestId('sell-next').click();
    await page.getByTestId('sell-confirm').click();
    await expect(page.getByTestId('sell-done')).toBeVisible({ timeout: 15_000 });

    await openTomorrowClass();
    await page.getByTestId('book-search').fill(memberName);
    await page.getByTestId('book-pick').filter({ hasText: memberName }).click();
    await expect(page.getByTestId('occurrence-booking').filter({ hasText: memberName })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('occurrence-drawer')).toContainText('1/2');
    sale.assertClean();
  });

  test('E2E-20d: aula cancelada no dia avisa o motivo e derruba as reservas', async () => {
    const monitor = attachRuntimeMonitors(page);
    await page.getByTestId('occurrence-cancel-reason').fill('Manutenção do box');
    await page.getByTestId('occurrence-cancel').click();
    await expect(page.getByTestId('occurrence-canceled')).toContainText('Manutenção do box', { timeout: 15_000 });
    await expect(page.getByTestId('occurrence-booking')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('agenda-grid').getByTestId('agenda-class').filter({ hasText: modalityName })).toContainText(copy.canceled);
    monitor.assertClean();
  });
});
