import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { ptBR } from '../src/i18n';
import {
  assertRealBackendReady,
  attachRuntimeMonitors,
  gotoHydrated,
  loginViaUi,
  navigateInShell,
  PHASE0_E2E_USERS,
} from './helpers/phase0-e2e';

const copy = ptBR.ops.crossfit;

/**
 * Fase 6 — CrossFit contra API e PostgreSQL reais: ligar o módulo, criar o WOD a partir de um
 * benchmark, lançar resultados RX/CAP, ranking, cronômetro do modo TV e histórico do aluno.
 */
test.describe('Fase 6 — CrossFit com o dono da academia A (E2E-17)', () => {
  test.describe.configure({ mode: 'serial' });
  let context: BrowserContext;
  let page: Page;
  let wodUrl = '';
  const stamp = Date.now().toString(36);
  const athletes = [`Atleta Um ${stamp}`, `Atleta Dois ${stamp}`];
  const memberUrls: string[] = [];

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

  test('E2E-17a: liga o módulo, cria o WOD pelo benchmark Fran e lança resultados com ranking', async () => {
    const monitor = attachRuntimeMonitors(page);
    for (const [i, name] of athletes.entries()) {
      await navigateInShell(page, '/admin/alunos');
      await page.getByTestId('open-create-member').click();
      const form = page.getByTestId('member-form');
      await form.locator('input[name="fullName"]').fill(name);
      await form.locator('input[name="phone"]').fill(`389${i + 1}${String(Date.now()).slice(-7)}`);
      await page.getByTestId('member-save-without-plan').click();
      await page.waitForURL(/\/admin\/alunos\/(?!novo$)[^/]+$/, { timeout: 15_000 });
      memberUrls.push(new URL(page.url()).pathname);
    }

    // Desligado por padrão: aviso com atalho para Módulos
    await gotoHydrated(page, '/admin/crossfit');
    await expect(page.getByTestId('crossfit-module-off')).toBeVisible();
    await expect(page.getByRole('link', { name: ptBR.admin.nav.crossfit })).toHaveCount(0);
    await page.getByRole('link', { name: copy.moduleOff.action }).click();
    await page.waitForURL(/\/admin\/modulos$/);
    await page.getByRole('switch', { name: /desativar CrossFit$/ }).click();
    await page.getByTestId('save-modules').click();
    await expect(page.getByTestId('save-modules')).toHaveCount(0);
    await page.getByRole('link', { name: ptBR.admin.nav.crossfit }).first().click();
    await page.waitForURL(/\/admin\/crossfit$/);

    // WOD a partir do benchmark
    await page.getByTestId('wod-new').click();
    const drawer = page.getByRole('dialog', { name: copy.form.newTitle });
    await drawer.getByTestId('wod-preset').selectOption('Fran');
    await expect(drawer.getByTestId('wod-title')).toHaveValue('Fran');
    await expect(drawer.getByTestId('wod-timecap')).toHaveValue('10:00');
    await expect(drawer.getByTestId('wod-description')).toHaveValue(/Thruster \(43\/30 kg\)/);
    await drawer.getByTestId('wod-save').click();
    await page.waitForURL(/\/admin\/crossfit\/[^/?]+$/, { timeout: 15_000 });
    wodUrl = new URL(page.url()).pathname;
    await expect(page.getByText(copy.form.created)).toBeVisible();
    await expect(page.getByTestId('wod-summary')).toContainText('For Time · cap 10:00');
    await expect(page.getByTestId('wod-scaled-card')).toContainText('ring row');

    const add = async (name: string, fill: (d: ReturnType<Page['getByRole']>) => Promise<void>) => {
      await page.getByTestId('result-add').click();
      const d = page.getByRole('dialog', { name: copy.result.title });
      await d.getByTestId('result-member-search').fill(name.split(' ').slice(0, 2).join(' '));
      await d.getByRole('button', { name: `${copy.result.choose} ${name}` }).click();
      await fill(d);
      await d.getByTestId('result-save').click();
      await expect(d).toBeHidden();
    };
    await add(athletes[1]!, async (d) => {
      await d.getByRole('switch', { name: copy.result.capped }).click();
      await d.getByTestId('result-reps').fill('80');
    });
    await add(athletes[0]!, async (d) => { await d.getByTestId('result-time').fill('4:32'); });

    const rows = page.getByTestId('ranking-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(athletes[0]!);
    await expect(rows.nth(0)).toContainText('4:32');
    await expect(rows.nth(0)).toContainText(copy.detail.firstTime);
    await expect(rows.nth(1)).toContainText('CAP + 80 reps');
    await expect(page.getByTestId('benchmark-board')).toContainText(athletes[0]!);
    monitor.assertClean();
  });

  test('E2E-17b: modo TV — contagem de 10 s, relógio do For Time, pausa; histórico do aluno', async () => {
    const monitor = attachRuntimeMonitors(page);
    await page.clock.install();
    await page.goto(`${wodUrl}/tv`);
    const screen = page.getByTestId('wod-tv-screen');
    await expect(screen).toBeVisible();
    await expect(page.getByTestId('tv-phase')).toHaveText(copy.tv.ready);
    await expect(page.getByTestId('tv-clock')).toHaveText('0:00');
    await expect(page.getByTestId('tv-description')).toContainText('Thruster');

    await page.getByTestId('tv-toggle').click();
    await page.clock.runFor(1_000);
    await expect(page.getByTestId('tv-phase')).toHaveText(copy.tv.countdown);
    await expect(page.getByTestId('tv-clock')).toHaveText('0:09');
    await page.clock.runFor(14_000);
    await expect(page.getByTestId('tv-phase')).toHaveText(copy.tv.work);
    await expect(page.getByTestId('tv-clock')).toHaveText('0:05');
    await page.keyboard.press('Space');
    await expect(page.getByTestId('tv-toggle')).toHaveText(copy.tv.resume);
    await page.clock.runFor(5_000);
    await expect(page.getByTestId('tv-clock')).toHaveText('0:05');
    await page.getByTestId('tv-scaled').click();
    await expect(page.getByTestId('tv-description')).toContainText('ring row');
    await page.keyboard.press('Escape');
    await page.waitForURL(new RegExp(`${wodUrl}$`));

    await page.goto(`${memberUrls[0]}?aba=treino`);
    const card = page.getByTestId('member-wod-card');
    await expect(card.getByTestId('member-benchmarks')).toContainText('Fran');
    await expect(card.getByTestId('member-benchmarks')).toContainText('4:32');
    await expect(card.getByTestId('member-recent-wods')).toContainText('1º de 2');
    monitor.assertClean();
  });
});
