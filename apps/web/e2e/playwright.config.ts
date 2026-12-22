import { defineConfig, devices } from '@playwright/test';

/**
 * Configuração Playwright E2E da Fase 0 — Supineiro.
 * Pré-requisito real (sem mocks): API (@shapeiro/api), Web (@shapeiro/web) e PostgreSQL de teste ativos.
 * Execução (a partir da raiz do monorepo):
 *   npm run test:e2e:install --workspace=@shapeiro/web   # uma vez: baixa o Chromium do Playwright
 *   npm run test:e2e --workspace=@shapeiro/web
 */
export default defineConfig({
  testDir: '.',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
