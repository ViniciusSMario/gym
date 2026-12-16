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

const copy = ptBR.ops.workouts;

/**
 * Fase 3 — montagem de treino contra API e PostgreSQL reais: modelo A/B com exercícios da
 * biblioteca, prescrição para o aluno pela ficha dele e registro do treino feito.
 */
test.describe('Fase 3 — Montagem de treino com o dono da academia A (E2E-14)', () => {
  test.describe.configure({ mode: 'serial' });
  let context: BrowserContext;
  let page: Page;
  const suffix = Date.now().toString(36);
  const templateName = `Hipertrofia E2E ${suffix}`;
  const memberName = `Aluna Treino ${suffix}`;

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

  async function addExercise(search: string, name: string) {
    await page.getByTestId('workout-add-exercise').click();
    const picker = page.getByRole('dialog', { name: new RegExp(copy.picker.title.split(' {label}')[0]!) });
    await picker.getByRole('searchbox', { name: copy.picker.search }).fill(search);
    await picker.getByRole('button', { name: `${copy.picker.add} ${name}`, exact: true }).click();
    await expect(picker.getByRole('status')).toContainText(name);
    await picker.getByRole('button', { name: ptBR.common.close, exact: true }).last().click();
    await expect(picker).toBeHidden();
  }

  test('E2E-14a: monta um modelo A/B com exercícios da biblioteca, carga e método, e salva', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/treinos');
    await expect(page.getByRole('heading', { level: 1, name: copy.title })).toBeVisible();
    await page.getByTestId('open-create-template').click();
    await page.waitForURL(/\/admin\/treinos\/novo$/);
    await expect(page.getByTestId('workout-title')).toHaveText(copy.editor.newTemplateTitle);

    await page.getByTestId('workout-name').fill(templateName);
    await addExercise('supino reto', 'Supino reto com barra');
    const item = page.getByTestId('workout-item').first();
    await item.getByLabel(copy.editor.load).fill('40');
    await item.getByLabel(copy.editor.reps).fill('8-12');
    await item.getByLabel(copy.editor.method).selectOption('DROP_SET');

    await page.getByTestId('workout-add-day').click();
    await expect(page.getByTestId('workout-day-B')).toHaveAttribute('aria-selected', 'true');
    // Salvar com o treino B vazio é barrado antes de ir ao servidor
    await page.getByTestId('workout-save').click();
    await expect(page.getByText(copy.editor.needExercise)).toBeVisible();
    await addExercise('agachamento livre', 'Agachamento livre com barra');

    await page.getByTestId('workout-save').click();
    await page.waitForURL(/\/admin\/treinos\/(?!novo)[^/]+$/, { timeout: 15_000 });
    await expect(page.getByTestId('workout-title')).toHaveText(templateName);

    await page.reload();
    await expect(page.getByTestId('workout-title')).toHaveText(templateName);
    // Ficha salva abre como papel: um quadro por treino, com séries, carga e método
    const sheetA = page.getByTestId('workout-sheet-day-A');
    await expect(sheetA.getByTestId('workout-sheet-item')).toHaveCount(1);
    await expect(sheetA).toContainText('40 kg');
    await expect(sheetA).toContainText(copy.method.DROP_SET);
    await expect(page.getByTestId('workout-sheet-day-B')).toContainText('Agachamento livre com barra');
    await page.getByTestId('workout-edit').click();
    await expect(page.getByTestId('workout-day-A')).toContainText('1');
    const saved = page.getByTestId('workout-item').first();
    await expect(saved.getByLabel(copy.editor.load)).toHaveValue('40');
    await expect(saved.getByLabel(copy.editor.method)).toHaveValue('DROP_SET');
    await page.getByTestId('workout-day-B').click();
    await expect(page.getByTestId('workout-item').first()).toContainText('Agachamento livre com barra');

    await navigateInShell(page, '/admin/treinos');
    await expect(page.getByTestId('workout-card').filter({ hasText: templateName })).toContainText('A · B');
    monitor.assertClean();
  });

  test('E2E-14b: na ficha do aluno, usa o modelo, registra o treino feito e vê no histórico', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/alunos');
    await page.getByTestId('open-create-member').click();
    const form = page.getByTestId('member-form');
    await form.locator('input[name="fullName"]').fill(memberName);
    await form.locator('input[name="phone"]').fill(`3896${String(Date.now()).slice(-7)}`);
    await page.getByTestId('member-save-without-plan').click();
    await page.waitForURL(/\/admin\/alunos\/(?!novo$)[^/]+$/, { timeout: 15_000 });
    const memberUrl = new URL(page.url()).pathname;

    await page.getByTestId('member-tab-treino').click();
    const card = page.getByTestId('member-workout-card');
    await expect(card.getByText(copy.member.none)).toBeVisible();
    await card.getByTestId('member-use-template').click();
    const templates = page.getByRole('dialog', { name: new RegExp(memberName) });
    await templates.getByRole('button', { name: `${copy.prescribe.choose} ${templateName}` }).click();
    await page.waitForURL(/\/admin\/treinos\/[^/]+$/, { timeout: 15_000 });
    await expect(page.getByText(new RegExp(memberName)).first()).toBeVisible();

    await page.getByTestId('workout-log').click();
    const log = page.getByRole('dialog', { name: copy.session.title });
    await log.getByLabel('Supino reto com barra Série 1 Reps').fill('10');
    await log.getByLabel('Supino reto com barra Série 1 kg').fill('42,5');
    await log.getByLabel(copy.session.effort).selectOption('8');
    await log.getByTestId('session-save').click();
    await expect(log).toBeHidden();
    await expect(page.getByText(copy.session.saved)).toBeVisible();

    await page.goto(`${memberUrl}?aba=treino`);
    await expect(card).toContainText(templateName);
    const session = page.getByTestId('member-session').first();
    await expect(session).toContainText(copy.editor.dayTab.replace('{label}', 'A'));
    await expect(session).toContainText('esforço 8/10');
    await expect(session).toContainText('425 kg');
    await expect(session).toContainText('Supino reto com barra');
    monitor.assertClean();
  });
});
