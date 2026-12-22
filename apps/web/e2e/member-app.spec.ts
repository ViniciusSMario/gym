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
  PHASE0_E2E_USERS,
} from './helpers/phase0-e2e';

const copy = ptBR.memberApp;
const staffCopy = ptBR.ops.memberApp;

/**
 * Fase 7 — app do aluno contra API e PostgreSQL reais: a recepção gera o link, o aluno ativa no
 * celular, faz o treino com cronômetro de descanso, vê a evolução e mostra o QR na recepção.
 */
test.describe('Fase 7 — App do aluno (E2E-18)', () => {
  test.describe.configure({ mode: 'serial' });
  let staffContext: BrowserContext;
  let phoneContext: BrowserContext;
  let staff: Page;
  let phone: Page;
  let session: LoginResponse;
  let memberId = '';
  let activationLink = '';
  let checkinCode = '';
  const stamp = Date.now().toString(36);
  const memberName = `Aluna App ${stamp}`;
  const email = `aluna.${stamp}@app.test`;
  const password = 'SenhaForte#2026';

  test.beforeAll(async ({ browser }, testInfo) => {
    const use = testInfo.project.use;
    staffContext = await browser.newContext({
      baseURL: use.baseURL, locale: use.locale, timezoneId: use.timezoneId, viewport: use.viewport,
      userAgent: use.userAgent, deviceScaleFactor: use.deviceScaleFactor,
    });
    phoneContext = await browser.newContext({
      baseURL: use.baseURL, locale: use.locale, timezoneId: use.timezoneId,
      viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
    });
    staff = await staffContext.newPage();
    phone = await phoneContext.newPage();
    await assertRealBackendReady(staff);
    session = await loginViaUi(staff, PHASE0_E2E_USERS.ownerA);

    // Prepara pela API: aluno e ficha A/B (montar ficha pela tela já é coberto no E2E de treinos)
    const unitId = session.user.activeUnitId ?? session.user.accessibleUnits[0]!.id;
    const headers = { Authorization: `Bearer ${session.tokens.accessToken}`, 'x-unit-id': unitId };
    const member = await staff.request.post(`${E2E_API_BASE_URL}/members`, {
      headers, data: { fullName: memberName, phone: `3897${String(Date.now()).slice(-7)}` },
    });
    expect(member.status()).toBe(201);
    memberId = ((await member.json()) as { id: string }).id;
    const exercises = await staff.request.get(`${E2E_API_BASE_URL}/exercises?pageSize=2`, { headers });
    const [ex1, ex2] = ((await exercises.json()) as { items: Array<{ id: string }> }).items;
    const plan = await staff.request.post(`${E2E_API_BASE_URL}/workout-plans`, {
      headers,
      data: {
        name: 'Hipertrofia A/B', goal: 'HYPERTROPHY', level: 'BEGINNER', memberId,
        days: [
          { label: 'A', name: 'Superiores', items: [
            { exerciseId: ex1!.id, sets: 2, reps: '10-12', loadKg: 20, restSeconds: 45 },
            { exerciseId: ex2!.id, sets: 2, reps: '12', loadKg: 12.5, restSeconds: 30 },
          ] },
          { label: 'B', name: 'Inferiores', items: [{ exerciseId: ex2!.id, sets: 3, reps: '15', loadKg: null }] },
        ],
      },
    });
    expect(plan.status()).toBe(201);
    const assessment = await staff.request.post(`${E2E_API_BASE_URL}/assessments`, {
      headers,
      data: {
        memberId, assessedOn: '2026-12-01', sex: 'FEMALE', weightKg: 64.2, heightCm: 165, protocol: 'BIOIMPEDANCE', bodyFatPercentInput: 24.5,
        skinfolds: {}, measurements: { WAIST: 72, HIPS: 99, ARM_RELAXED_RIGHT: 28, THIGH_RIGHT: 56 },
      },
    });
    expect(assessment.status()).toBe(201);
  });

  test.afterAll(async () => {
    await phoneContext?.close();
    await staffContext?.close();
  });

  test('E2E-18a: recepção gera o link de ativação (com QR) na ficha do aluno', async () => {
    const monitor = attachRuntimeMonitors(staff);
    await gotoHydrated(staff, `/admin/alunos/${memberId}?aba=cadastro`);
    const card = staff.getByTestId('member-app-card');
    await expect(card.getByTestId('member-app-status')).toHaveText(staffCopy.status.NONE);
    await card.getByTestId('member-app-invite-button').click();
    await expect(card.getByTestId('member-app-status')).toHaveText(staffCopy.status.INVITED);
    await expect(card.getByRole('img', { name: staffCopy.qrAlt })).toBeVisible();
    activationLink = await card.getByTestId('member-app-link').inputValue();
    expect(activationLink).toMatch(/\/app\/ativar\?token=[A-Za-z0-9_-]{43}$/);
    monitor.assertClean();
  });

  test('E2E-18b: aluno ativa no celular, faz o treino com descanso cronometrado e vê a evolução', async () => {
    const monitor = attachRuntimeMonitors(phone);
    await gotoHydrated(phone, new URL(activationLink).pathname + new URL(activationLink).search);
    await expect(phone.getByRole('heading', { name: 'Olá, Aluna!' })).toBeVisible();
    await phone.getByTestId('member-activate-email').fill(email);
    await phone.getByTestId('member-activate-password').fill(password);
    await phone.getByTestId('member-activate-confirm').fill('outra-senha');
    await phone.getByTestId('member-activate-submit').click();
    await expect(phone.getByText(copy.activate.mismatch)).toBeVisible();
    await phone.getByTestId('member-activate-confirm').fill(password);
    await phone.getByTestId('member-activate-submit').click();
    await phone.waitForURL(/\/app$/, { timeout: 15_000 });
    await expect(phone.getByTestId('member-greeting')).toHaveText('Olá, Aluna');

    // Recarregar mantém a sessão (cookie HttpOnly de renovação)
    await phone.reload();
    await expect(phone.getByTestId('member-greeting')).toBeVisible({ timeout: 15_000 });
    const hero = phone.getByTestId('member-today-plan');
    await expect(hero).toContainText('Treino A · Superiores');
    await phone.getByTestId('member-start-workout').click();
    await phone.waitForURL(/\/app\/treino\?dia=/);
    await expect(phone.getByTestId('workout-title')).toHaveText('Treino A · Superiores');
    const items = phone.getByTestId('workout-item');
    await expect(items).toHaveCount(2);

    // Série 1 feita: o descanso de 45 s começa; +15 s soma; pular fecha
    const first = items.nth(0);
    await expect(first.getByRole('textbox', { name: /Reps · Série 1/ })).toHaveValue('10');
    await expect(first.getByRole('textbox', { name: /kg · Série 1/ })).toHaveValue('20');
    await first.getByTestId('workout-set-done').nth(0).click();
    const timer = phone.getByTestId('rest-timer');
    await expect(timer).toBeVisible();
    await expect(timer.getByTestId('rest-left')).toHaveText(/^0:4\d$/);
    await timer.getByTestId('rest-plus').click();
    await expect(timer.getByTestId('rest-left')).toHaveText(/^(0:5\d|1:00)$/);
    await timer.getByTestId('rest-skip').click();
    await expect(timer).toBeHidden();

    // Série 2 com carga maior
    await first.getByRole('textbox', { name: /kg · Série 2/ }).fill('22,5');
    await first.getByTestId('workout-set-done').nth(1).click();
    await phone.getByTestId('rest-skip').click();
    await phone.getByTestId('workout-effort').selectOption('8');
    await expect(phone.getByTestId('workout-finish')).toHaveText('Concluir treino · 2 séries');
    await phone.getByTestId('workout-finish').click();
    await expect(phone.getByTestId('workout-saved')).toContainText('2 séries de Treino A · Superiores');

    // Início sugere o B; evolução conta o treino e o recorde
    await phone.getByTestId('member-tab-hoje').click();
    await expect(phone.getByTestId('member-today-plan')).toContainText('Treino B · Inferiores');
    await expect(phone.getByTestId('member-week')).toContainText('1 treino nesta semana');
    await phone.getByTestId('member-tab-evolucao').click();
    await expect(phone.getByTestId('member-progress-frequency')).toContainText('1 treino nos últimos 30 dias');
    await expect(phone.getByTestId('member-record').first()).toContainText('22,5 kg');

    // Seu corpo: manequim montado com a avaliação; a roupa escolhida fica salva no perfil
    const body = phone.getByTestId('member-body');
    await expect(body.getByTestId('body-mannequin').locator('canvas')).toBeVisible({ timeout: 20_000 });
    await body.getByTestId('look-outfit').locator('[data-value="TANK_SHORTS"]').click();
    await body.getByTestId('look-top').locator('[data-value="CORAL"]').click();
    await expect(body.getByTestId('look-status')).toHaveText(ptBR.mannequin.look.saved);
    await phone.reload();
    await expect(phone.getByTestId('look-outfit').locator('[data-value="TANK_SHORTS"]')).toHaveAttribute('aria-checked', 'true', { timeout: 15_000 });
    await expect(phone.getByTestId('look-top').locator('[data-value="CORAL"]')).toHaveAttribute('aria-checked', 'true');

    // QR de check-in
    await phone.getByTestId('member-tab-checkin').click();
    const qr = phone.getByTestId('member-checkin-qr');
    await expect(qr).toBeVisible();
    checkinCode = (await qr.getAttribute('data-qr-value')) ?? '';
    expect(checkinCode).toMatch(/^PFC1\./);
    monitor.assertClean();
  });

  test('E2E-18c: recepção lê o QR, vê quem é e o treino aparece como registrado pelo aluno', async () => {
    const monitor = attachRuntimeMonitors(staff);
    await gotoHydrated(staff, '/admin/checkin');
    await staff.getByTestId('checkin-qr-input').fill(checkinCode);
    await staff.getByTestId('checkin-qr-input').press('Enter');
    await expect(staff.getByTestId('checkin-decision')).toContainText(memberName);

    await gotoHydrated(staff, `/admin/alunos/${memberId}?aba=cadastro`);
    await expect(staff.getByTestId('member-app-status')).toHaveText(staffCopy.status.ACTIVE);
    await expect(staff.getByTestId('member-app-card')).toContainText(email);
    monitor.assertClean();
  });

  test('E2E-18d: sair e entrar de novo; tirar o acesso derruba o app', async () => {
    const monitor = attachRuntimeMonitors(phone);
    await phone.getByTestId('member-account-link').click();
    await expect(phone.getByTestId('account-plan')).toContainText(copy.account.noPlan);
    await expect(phone.getByTestId('account-no-open')).toBeVisible();
    await phone.getByTestId('member-logout').click();
    await phone.waitForURL(/\/app\/entrar$/);
    await phone.getByTestId('member-login-email').fill(email);
    await phone.getByTestId('member-login-password').fill('senha-errada');
    await phone.getByTestId('member-login-submit').click();
    await expect(phone.getByText('E-mail ou senha incorretos.')).toBeVisible();
    await phone.getByTestId('member-login-password').fill(password);
    await phone.getByTestId('member-login-submit').click();
    await phone.waitForURL(/\/app$/);
    await expect(phone.getByTestId('member-academy')).toBeVisible();

    await staff.getByTestId('member-app-revoke').click();
    await staff.getByRole('alertdialog').getByRole('button', { name: staffCopy.revoke }).click();
    await expect(staff.getByTestId('member-app-status')).toHaveText(staffCopy.status.NONE);

    await phone.getByTestId('member-tab-evolucao').click();
    await phone.waitForURL(/\/app\/entrar$/, { timeout: 15_000 });
    monitor.assertClean();
  });
});
