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

/** PNG 1x1 válido. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const copy = ptBR.ops.assessments;

/**
 * Fase 4 — avaliação física contra API e PostgreSQL reais: anamnese, dobras com % de gordura
 * calculado na hora, perímetros direito/esquerdo, foto, manequim 3D e evolução por região.
 */
test.describe('Fase 4 — Avaliação física com o dono da academia A (E2E-15)', () => {
  test.describe.configure({ mode: 'serial' });
  let context: BrowserContext;
  let page: Page;
  let memberUrl = '';
  const memberName = `Aluno Avaliado ${Date.now().toString(36)}`;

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

  /** Modo avaliação: anamnese → sinais e peso → gordura → perímetros → conferir. */
  async function basics(date: string, weight: string) {
    await page.getByLabel(copy.form.assessedOn).fill(date);
    await page.getByTestId('assessment-weight').fill(weight);
    await page.getByTestId('assessment-height').fill('178,5');
  }
  async function measures(values: { armRight: string; armLeft: string; waist: string }) {
    await expect(page.getByTestId('wizard-perimetros')).toBeVisible();
    await page.getByTestId('measure-WAIST').fill(values.waist);
    await page.getByTestId('measure-HIPS').fill('100');
    await page.getByTestId('measure-ARM_RELAXED_RIGHT').fill(values.armRight);
    await page.getByTestId('measure-ARM_RELAXED_LEFT').fill(values.armLeft);
    await expect(page.getByTestId('wizard-measures-count')).toContainText('4 de 16');
  }
  const next = () => page.getByTestId('wizard-next').click();

  test('E2E-15a: modo avaliação — PAR-Q, sinais, dobras (Pollock 7) com % na hora, perímetros no manequim, conferência e fotos', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/alunos');
    await page.getByTestId('open-create-member').click();
    const form = page.getByTestId('member-form');
    await form.locator('input[name="fullName"]').fill(memberName);
    await form.locator('input[name="phone"]').fill(`3895${String(Date.now()).slice(-7)}`);
    await form.locator('input[name="birthDate"]').fill('1990-06-15');
    await page.getByTestId('member-save-without-plan').click();
    await page.waitForURL(/\/admin\/alunos\/(?!novo$)[^/]+$/, { timeout: 15_000 });
    memberUrl = new URL(page.url()).pathname;

    // Ficha sem avaliação: o cartão do corpo convida para a primeira
    await expect(page.getByTestId('profile-body')).toContainText(ptBR.ops.memberProfile.body.start, { timeout: 20_000 }); // three.js compila na 1ª visita
    await expect(page.getByTestId('alert-NO_PLAN')).toBeVisible(); // sem plano, o único aviso é o do plano
    await page.getByTestId('member-new-assessment').click();
    await page.waitForURL(/\/admin\/avaliacoes\/nova\?aluno=/);
    await expect(page.getByTestId('assessment-title')).toContainText(memberName);
    await expect(page.getByText(copy.wizard.first)).toBeVisible();

    // Primeira avaliação (mais antiga): só peso e medidas
    await next();
    await next(); // sem peso não avança
    await expect(page.getByText(copy.wizard.needWeight)).toBeVisible();
    await basics('2026-10-01', '84');
    await next();
    await page.getByTestId('assessment-protocol').selectOption('NONE');
    await next();
    await measures({ armRight: '33,8', armLeft: '33,1', waist: '89' });
    await next();
    await expect(page.getByTestId('wizard-checks')).toContainText(copy.wizard.checksNone);
    await page.getByTestId('assessment-save').click();
    await expect(page.getByTestId('wizard-saved')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('wizard-finish').click();
    await page.waitForURL(/\?aba=corpo$/, { timeout: 15_000 });

    // Segunda avaliação, completa: anamnese e altura vêm da anterior
    await page.getByTestId('member-new-assessment').click();
    await page.waitForURL(/\/admin\/avaliacoes\/nova\?aluno=/);
    await expect(page.getByText(/^Anterior em 01\/10\/2026/)).toBeVisible();
    await page.getByRole('radiogroup', { name: /^1\./ }).getByRole('radio', { name: copy.form.no }).click();
    await page.getByRole('radiogroup', { name: /^5\./ }).getByRole('radio', { name: copy.form.yes }).click();
    await expect(page.getByTestId('vital-PARQ_YES')).toBeVisible();
    // PAR-Q pela metade não avança (sumiria ao salvar); responde o resto com "não"
    await next();
    await expect(page.getByText(copy.form.parqIncomplete.replace('{missing} {missing|pergunta|perguntas}', '5 perguntas'))).toBeVisible();
    for (const q of [2, 3, 4, 6, 7]) {
      await page.getByRole('radiogroup', { name: new RegExp(`^${q}\\.`) }).getByRole('radio', { name: copy.form.no }).click();
    }
    await next();
    await expect(page.getByTestId('assessment-height')).toHaveValue('178,5');
    await basics('2026-12-01', '82,4');
    await page.getByLabel(copy.form.systolic).fill('145');
    await page.getByLabel(copy.form.diastolic).fill('92');
    await expect(page.getByTestId('vital-BP_HIGH')).toBeVisible();
    await next();
    await page.getByTestId('assessment-protocol').selectOption('POLLOCK_7');
    const folds = { CHEST: '10', MIDAXILLARY: '12', TRICEPS: '9', SUBSCAPULAR: '14', ABDOMINAL: '20', SUPRAILIAC: '15', THIGH: '13' };
    for (const [site, value] of Object.entries(folds)) await page.getByTestId(`skinfold-${site}`).fill(value);
    const preview = page.getByTestId('assessment-preview');
    await expect(preview).toContainText('14,4%');
    await expect(preview).toContainText('25,9');
    await next();
    await measures({ armRight: '34,2', armLeft: '33,6', waist: '86,5' });
    await next();
    await expect(page.getByTestId('review-weight')).toContainText('82,4 kg');
    await expect(page.getByTestId('review-weight')).toContainText('−1,6 kg');
    await expect(page.getByTestId('wizard-checks').getByTestId('vital-BP_HIGH')).toBeVisible();
    await page.getByTestId('assessment-save').click();
    await expect(page.getByTestId('wizard-saved')).toBeVisible({ timeout: 15_000 });

    // Foto de frente, logo depois de salvar
    await page.getByTestId('photo-input-FRONT').setInputFiles({ name: 'frente.png', mimeType: 'image/png', buffer: PNG });
    const photo = page.getByTestId('photo-FRONT').locator('img');
    await expect(photo).toBeVisible();
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await page.getByTestId('wizard-finish').click();
    await page.waitForURL(/\?aba=corpo$/, { timeout: 15_000 });
    monitor.assertClean();
  });

  test('E2E-15b: evolução — manequim 3D, resumo com diferença e região com direito × esquerdo', async () => {
    const monitor = attachRuntimeMonitors(page);
    await page.goto(memberUrl);
    // Visão geral da ficha: o corpo desde a primeira avaliação
    await expect(page.getByTestId('transform-weight')).toContainText('82,4 kg');
    await expect(page.getByTestId('transform-weight')).toContainText('−1,6 kg');
    await page.getByTestId('member-tab-corpo').click();
    await page.waitForURL(/\?aba=corpo$/);
    await expect(page.getByTestId('assessment-latest')).toContainText('01/12/2026');
    await expect(page.getByTestId('stat-weight')).toContainText('82,4 kg');
    await expect(page.getByTestId('stat-weight')).toContainText('−1,6 kg');
    await expect(page.getByTestId('stat-bodyfat')).toContainText('14,4%');

    // O manequim desenha num canvas WebGL
    const canvas = page.getByTestId('body-mannequin').locator('canvas');
    await expect(canvas).toBeVisible({ timeout: 20_000 }); // em next dev o three.js compila na primeira visita

    await page.getByTestId('region-UPPER_ARM_RIGHT').click();
    const detail = page.getByTestId('region-detail-UPPER_ARM_RIGHT');
    await expect(detail).toContainText('34,2 cm');
    await expect(detail).toContainText('33,6 cm');
    await expect(detail).toContainText(copy.sideDiff.replace('{value}', '0,6'));
    await expect(detail.getByTestId('evolution-chart').first()).toBeVisible();

    await page.getByTestId('mannequin-view-back').click();
    await expect(page.getByTestId('mannequin-view-back')).toHaveAttribute('aria-pressed', 'true');
    // duas avaliações: compara lado a lado e mostra o mapa do que mudou
    await expect(page.getByTestId('mannequin-mode-side')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('mannequin-mode-heat').click();
    await expect(page.getByTestId('mannequin-legend')).toBeVisible();
    await expect(page.getByTestId('mannequin-timeline')).toBeVisible();
    await expect(page.getByTestId('assessment-history').locator('li')).toHaveCount(2);

    // Laudo da avaliação: comparada com a anterior, com os alertas e o PAR-Q
    await page.getByTestId('assessment-history').locator('li').filter({ hasText: '01/12/2026' }).getByRole('link', { name: copy.openSheet }).click();
    await page.waitForURL(/\/admin\/avaliacoes\/(?!nova)[^/?]+$/, { timeout: 15_000 });
    const sheet = page.getByTestId('assessment-sheet');
    await expect(sheet).toContainText('01/10/2026'); // comparada com a primeira
    await expect(sheet.getByTestId('sheet-weight')).toContainText('82,4');
    await expect(sheet.getByTestId('sheet-weight')).toContainText('−1,6 kg');
    await expect(sheet.getByTestId('sheet-bodyfat')).toContainText('14,4');
    await expect(sheet.getByTestId('sheet-alerts')).toContainText(copy.wizard.vital.BP_HIGH);
    await expect(sheet.getByTestId('sheet-parq')).toContainText('1 pergunta');
    await expect(sheet.getByTestId('sheet-row-ARM_RELAXED_RIGHT')).toContainText('34,2 cm');
    await page.getByTestId('assessment-edit').click();
    await expect(page.getByTestId('assessment-weight')).toHaveValue('82,4');
    monitor.assertClean();
  });
});
