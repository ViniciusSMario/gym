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
const copy = ptBR.ops.exercises;

/**
 * Fase 2 — biblioteca de exercícios contra API e PostgreSQL reais: catálogo com mídia,
 * busca sem acento, ficha com créditos e exercício próprio com imagem enviada.
 */
test.describe('Fase 2 — Biblioteca de exercícios com o dono da academia A (E2E-13)', () => {
  test.describe.configure({ mode: 'serial' });
  let context: BrowserContext;
  let page: Page;
  const customName = `Remada E2E ${Date.now().toString(36)}`;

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

  test('E2E-13a: catálogo abre com mídia; busca sem acento e filtro por grupo funcionam; a ficha mostra os créditos', async () => {
    const monitor = attachRuntimeMonitors(page);
    await navigateInShell(page, '/admin/exercicios');
    await expect(page.getByRole('heading', { level: 1, name: copy.title })).toBeVisible();
    const cards = page.getByTestId('exercise-card');
    await expect(cards.first()).toBeVisible();
    await expect(page.getByTestId('exercises-total')).toContainText(/\d{3} exercício/);

    // A primeira mídia do catálogo carrega de verdade (imagem com pixels ou vídeo)
    const firstMedia = cards.first().getByTestId('exercise-animation').locator('img, video').first();
    await expect(firstMedia).toBeVisible();
    await expect.poll(() => firstMedia.evaluate((el) => (el instanceof HTMLImageElement ? el.naturalWidth : (el as HTMLVideoElement).readyState)))
      .toBeGreaterThan(0);

    await page.getByTestId('exercises-search').fill('elevacao pelvica');
    await expect(cards.filter({ hasText: 'Elevação pélvica' }).first()).toBeVisible();
    await expect(cards.filter({ hasNotText: /elevação pélvica/i })).toHaveCount(0);

    await page.getByTestId('exercises-search').fill('');
    await page.getByTestId('exercises-category').selectOption('CHEST');
    await expect(cards.first()).toContainText(copy.category.CHEST);
    await expect(cards.filter({ hasNotText: copy.category.CHEST })).toHaveCount(0);

    await cards.filter({ hasText: 'Supino reto com barra' }).first().click();
    const detail = page.getByRole('dialog', { name: 'Supino reto com barra' });
    await expect(detail.getByTestId('exercise-credits')).toContainText('CC-BY-SA');
    await expect(detail.getByText(copy.detail.readOnly)).toBeVisible();
    await expect(detail.getByTestId('exercise-edit')).toHaveCount(0);
    await detail.getByRole('button', { name: /fechar/i }).click();
    monitor.assertClean();
  });

  test('E2E-13b: professor/dono cadastra exercício próprio com imagem, vê na grade e exclui', async () => {
    const monitor = attachRuntimeMonitors(page);
    await page.getByTestId('exercises-category').selectOption('');
    await page.getByTestId('open-create-exercise').click();
    const drawer = page.getByRole('dialog', { name: copy.form.createTitle });
    await drawer.locator('input[name="name"]').fill(customName);
    await drawer.getByRole('combobox', { name: copy.form.category }).selectOption('BACK');
    await drawer.getByTestId('exercise-primary-muscles').getByRole('button', { name: copy.muscle.LATS }).click();
    await drawer.getByTestId('exercise-equipment').getByRole('button', { name: copy.equipment.RESISTANCE_BAND }).click();
    await drawer.getByTestId('exercise-media-input').setInputFiles({ name: 'remada.png', mimeType: 'image/png', buffer: PNG });
    await expect(drawer.getByText(copy.form.pendingMedia)).toBeVisible();

    const upload = page.waitForResponse((res) => res.request().method() === 'POST' && /\/exercises\/[^/]+\/media$/.test(new URL(res.url()).pathname));
    await drawer.getByTestId('exercise-form-submit').click();
    expect((await upload).status()).toBe(201);
    await expect(page.getByText(copy.created)).toBeVisible();

    // Abre a ficha do novo exercício, com a imagem servida por URL assinada da API
    const detail = page.getByRole('dialog', { name: customName });
    await expect(detail.getByText(copy.customBadge)).toBeVisible();
    await expect(detail.getByText(copy.muscle.LATS)).toBeVisible();
    const image = detail.getByTestId('exercise-animation').locator('img').first();
    await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1);
    await detail.getByRole('button', { name: /fechar/i }).click();

    await page.getByTestId('exercises-source').selectOption('CUSTOM');
    const card = page.getByTestId('exercise-card').filter({ hasText: customName });
    await expect(card).toContainText(copy.customBadge);

    await card.click();
    await page.getByRole('dialog', { name: customName }).getByTestId('exercise-remove').click();
    const confirm = page.getByRole('alertdialog');
    const removal = page.waitForResponse((res) => res.request().method() === 'DELETE' && /\/exercises\/[^/]+$/.test(new URL(res.url()).pathname));
    await confirm.getByRole('button', { name: copy.detail.remove }).click();
    expect((await removal).status()).toBe(204);
    await expect(page.getByText(copy.removed)).toBeVisible();
    await expect(page.getByTestId('exercise-card').filter({ hasText: customName })).toHaveCount(0);
    monitor.assertClean();
  });
});
