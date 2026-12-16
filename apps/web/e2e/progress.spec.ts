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

const copy = ptBR.ops.progress;
const workouts = ptBR.ops.workouts;

/**
 * Fase 5 — ficha e evolução do aluno contra API e PostgreSQL reais: objetivo com meta semanal,
 * frequência, recorde a partir do treino registrado e metas com prazo.
 */
test.describe('Fase 5 — Evolução do aluno com o dono da academia A (E2E-16)', () => {
  test.describe.configure({ mode: 'serial' });
  let context: BrowserContext;
  let page: Page;
  let memberUrl = '';
  const memberName = `Aluno Evolução ${Date.now().toString(36)}`;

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

  test('E2E-16a: treino registrado vira frequência e recorde; objetivo e meta semanal são salvos', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/alunos');
    await page.getByTestId('open-create-member').click();
    const form = page.getByTestId('member-form');
    await form.locator('input[name="fullName"]').fill(memberName);
    await form.locator('input[name="phone"]').fill(`3897${String(Date.now()).slice(-7)}`);
    await page.getByTestId('member-save-without-plan').click();
    await page.waitForURL(/\/admin\/alunos\/(?!novo$)[^/]+$/, { timeout: 15_000 });
    memberUrl = new URL(page.url()).pathname;
    await expect(page.getByTestId('member-goal')).toContainText(ptBR.ops.memberProfile.noGoal);

    // Ficha com supino e um treino registrado: 45 kg × 8
    await page.getByTestId('member-tab-treino').click();
    await page.getByTestId('member-workout-card').getByRole('button', { name: workouts.member.build }).click();
    await page.waitForURL(/\/admin\/treinos\/novo\?aluno=/);
    await page.getByTestId('workout-name').fill('Força A');
    await page.getByTestId('workout-add-exercise').click();
    const picker = page.getByRole('dialog', { name: new RegExp(workouts.picker.title.split(' {label}')[0]!) });
    await picker.getByRole('searchbox', { name: workouts.picker.search }).fill('supino reto');
    await picker.getByRole('button', { name: `${workouts.picker.add} Supino reto com barra`, exact: true }).click();
    await expect(picker.getByRole('status')).toContainText('Supino reto com barra');
    await picker.getByRole('button', { name: ptBR.common.close, exact: true }).last().click();
    await page.getByTestId('workout-save').click();
    await page.waitForURL(/\/admin\/treinos\/(?!novo)[^/?]+$/, { timeout: 15_000 });
    await page.getByTestId('workout-log').click();
    const log = page.getByRole('dialog', { name: workouts.session.title });
    await log.getByLabel('Supino reto com barra Série 1 Reps').fill('8');
    await log.getByLabel('Supino reto com barra Série 1 kg').fill('45');
    await log.getByTestId('session-save').click();
    await expect(log).toBeHidden();

    // Aba Treino: a ficha dia a dia, a frequência e os recordes
    await page.goto(memberUrl);
    await page.getByTestId('member-tab-treino').click();
    await page.waitForURL(/\?aba=treino$/);
    await expect(page.getByTestId('member-plan-days')).toContainText('Supino reto com barra');
    await expect(page.getByTestId('member-session')).toHaveCount(1);
    await expect(page.getByTestId('stat-sessions')).toContainText('1');
    await expect(page.getByTestId('frequency-chart')).toBeVisible();
    const records = page.getByTestId('progress-records');
    await expect(records).toContainText('Supino reto com barra');
    await expect(records).toContainText('45 kg × 8');
    await expect(records).toContainText('57 kg'); // Epley: 45 × (1 + 8/30)

    // Objetivo: pelo selo no topo da ficha, numa gaveta
    await page.getByTestId('member-goal').click();
    const objective = page.getByRole('dialog', { name: copy.profile.title });
    await objective.getByTestId('profile-goal').selectOption('STRENGTH');
    await objective.getByTestId('profile-weekly').selectOption('3');
    await objective.getByTestId('profile-notes').fill('Quer chegar a 50 kg no supino.');
    await objective.getByTestId('profile-save').click();
    await expect(objective).toBeHidden();
    await expect(page.getByText(copy.profile.saved)).toBeVisible();
    await expect(page.getByTestId('member-goal')).toContainText(`${workouts.goal.STRENGTH} · 3× por semana`);
    await expect(page.getByTestId('frequency-chart')).toContainText(copy.frequency.target);
    await expect(page.getByTestId('stat-streak')).not.toContainText('—');
    monitor.assertClean();
  });

  test('E2E-16b: metas com prazo — carga com ponto de partida, meta livre concluída e excluída', async () => {
    const monitor = attachRuntimeMonitors(page);
    // Metas ficam em Corpo e evolução (aluno sem avaliação: só o convite e as metas)
    await page.goto(`${memberUrl}?aba=corpo`);
    await expect(page.getByTestId('body-empty')).toBeVisible();
    const goals = page.getByTestId('progress-goals');
    await expect(goals).toContainText(copy.goals.empty);

    await page.getByTestId('goal-add').click();
    const drawer = page.getByRole('dialog', { name: copy.goals.form.title });
    await drawer.getByTestId('goal-type').selectOption('LIFT');
    await expect(drawer.getByTestId('goal-exercise')).toHaveValue(/.+/);
    await expect(drawer.getByText(copy.goals.form.targetHint.replace('{value}', '45 kg'))).toBeVisible();
    await drawer.getByTestId('goal-target').fill('50');
    await drawer.getByTestId('goal-deadline').fill('2027-03-01');
    await drawer.getByTestId('goal-save').click();
    await expect(drawer).toBeHidden();
    await expect(page.getByText(copy.goals.form.created)).toBeVisible();
    const lift = page.getByTestId('goals-active').locator('li').filter({ hasText: 'Supino reto com barra: 50 kg' });
    await expect(lift.getByTestId('goal-current')).toContainText('45 kg');
    await expect(lift.getByTestId('goal-progress')).toContainText('0%');

    await page.getByTestId('goal-add').click();
    await drawer.getByTestId('goal-type').selectOption('CUSTOM');
    await drawer.getByTestId('goal-save').click();
    await expect(drawer.getByText('Descreva a meta.').first()).toBeVisible(); // meta livre sem descrição é recusada
    await drawer.getByTestId('goal-title').fill('Fazer 10 barras fixas');
    await drawer.getByTestId('goal-save').click();
    await expect(drawer).toBeHidden();

    const custom = page.getByTestId('goals-active').locator('li').filter({ hasText: 'Fazer 10 barras fixas' });
    await custom.getByTestId('goal-complete').click();
    await expect(page.getByTestId('goals-active').locator('li')).toHaveCount(1);
    await goals.getByText(new RegExp(`^${copy.goals.closed}`)).click();
    const closed = page.getByTestId('goals-closed').locator('li').filter({ hasText: 'Fazer 10 barras fixas' });
    await expect(closed).toContainText(copy.goals.achievedOn.split(' {date}')[0]!);
    await closed.getByRole('button', { name: `${copy.goals.remove}: Fazer 10 barras fixas` }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: copy.goals.remove }).click();
    await expect(page.getByTestId('goals-closed')).toHaveCount(0);

    await page.goto(memberUrl);
    await expect(page.getByTestId('member-goal')).toContainText(`${workouts.goal.STRENGTH} · 3× por semana`);
    await page.getByTestId('member-tab-corpo').click();
    await expect(page.getByTestId('goals-active')).toContainText('Supino reto com barra: 50 kg');
    monitor.assertClean();
  });
});
