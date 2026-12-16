import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { LoginResponseSchema } from '@shapeiro/contracts';
import type { LoginResponse } from '@shapeiro/contracts';

export const E2E_API_BASE_URL = (
  process.env.E2E_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:3001/api/v1'
).replace(/\/+$/, '');

/**
 * Credenciais fictícias das fixtures canônicas da Fase 0.
 * Tenant A: 2 unidades ativas (singleUnitMode: false).
 * Tenant B: 1 unidade ativa (singleUnitMode: true).
 */
const ADMIN_A_EMAIL = process.env.E2E_ADMIN_A_EMAIL || 'admin@orga.phase0.test';
const ADMIN_A_PASSWORD = process.env.E2E_ADMIN_A_PASSWORD || 'TestPass!Phase0';

export const PHASE0_E2E_USERS = {
  adminA: {
    email: ADMIN_A_EMAIL,
    password: ADMIN_A_PASSWORD,
  },
  /**
   * Perfil "Somente Leitura" (organization.read + units.read) do Tenant A.
   * As fixtures geram `viewer.a.<runId>@phase0.test` com a mesma senha de adminA.
   */
  viewerA: {
    email: process.env.E2E_VIEWER_A_EMAIL || ADMIN_A_EMAIL.replace(/^admin\.a\./, 'viewer.a.'),
    password: process.env.E2E_VIEWER_A_PASSWORD || ADMIN_A_PASSWORD,
  },
  /** Dono da academia A (permissões padrão de dono), criado pelo executor local para as telas da recepção. */
  ownerA: {
    email: process.env.E2E_OWNER_A_EMAIL || ADMIN_A_EMAIL.replace(/^admin\.a\./, 'owner.a.'),
    password: ADMIN_A_PASSWORD,
  },
  adminB: {
    email: process.env.E2E_ADMIN_B_EMAIL || 'admin@orgb.phase0.test',
    password: process.env.E2E_ADMIN_B_PASSWORD || 'TestPass!Phase0',
  },
} as const;

export interface RuntimeMonitor {
  pageErrors: string[];
  hydrationErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
  assertClean: () => void;
}

/**
 * Confirma que a API real e o PostgreSQL estão ativos antes de rodar qualquer fluxo E2E.
 * Nunca substitui API real por mocks de rede.
 */
export async function assertRealBackendReady(page: Page): Promise<void> {
  let response;
  try {
    response = await page.request.get(`${E2E_API_BASE_URL}/health`);
  } catch (error) {
    throw new Error(
      `Bloqueio B-001: API real inacessível em ${E2E_API_BASE_URL}/health (${error instanceof Error ? error.message : 'erro de rede'}). Suba PostgreSQL + @shapeiro/api + @shapeiro/web antes de executar os testes E2E.`,
    );
  }

  if (!response.ok()) {
    throw new Error(
      `Bloqueio B-001: ${E2E_API_BASE_URL}/health retornou HTTP ${response.status()}.`,
    );
  }

  const body = (await response.json()) as {
    status?: string;
    checks?: { database?: string };
  };

  if (body.status !== 'ok' || body.checks?.database !== 'up') {
    throw new Error(
      `Bloqueio B-001: API respondeu status="${body.status ?? 'unknown'}" e database="${body.checks?.database ?? 'unknown'}". Os testes E2E exigem PostgreSQL real ativo.`,
    );
  }
}

/**
 * `expectedHttpErrors` lista status (ex.: 403, 409) que o teste provoca de propósito;
 * o aviso "Failed to load resource" do navegador para eles não conta como erro.
 */
export function attachRuntimeMonitors(
  page: Page,
  options: { expectedHttpErrors?: number[] } = {},
): RuntimeMonitor {
  // 429: só o login espera e repete (loginViaUi), e ele mesmo exige 200 no fim.
  const expectedStatuses = [401, 429, ...(options.expectedHttpErrors ?? [])];
  const pageErrors: string[] = [];
  const hydrationErrors: string[] = [];
  const consoleErrors: string[] = [];
  const serverErrors: string[] = [];

  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (/hydrat|did not match|server html/i.test(text)) {
        hydrationErrors.push(text);
      } else if (
        !expectedStatuses.some((status) =>
          new RegExp(`failed to load resource.*\\b${status}\\b`, 'i').test(text),
        )
      ) {
        consoleErrors.push(text);
      }
    }
  });

  page.on('response', (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  });

  return {
    pageErrors,
    hydrationErrors,
    consoleErrors,
    serverErrors,
    assertClean: () => {
      expect(pageErrors).toEqual([]);
      expect(hydrationErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
      expect(serverErrors).toEqual([]);
    },
  };
}

/**
 * Navega e aguarda a rede ociosa para garantir que o React já hidratou a página.
 * Preencher inputs controlados antes da hidratação faz o React descartar os valores,
 * e o submit fica bloqueado pela validação nativa (`required`) sem chamar a API.
 */
export async function gotoHydrated(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'networkidle' });
}

export async function loginViaUi(
  page: Page,
  credentials: { email: string; password: string },
): Promise<LoginResponse> {
  await gotoHydrated(page, '/login');
  await page.locator('input[name="email"]').fill(credentials.email);
  await page.locator('input[name="password"]').fill(credentials.password);

  const submit = async () => {
    const responsePromise = page.waitForResponse(
      (res) => res.url().includes('/auth/login') && res.request().method() === 'POST',
      { timeout: 15_000 },
    );
    await page.getByTestId('login-submit').click();
    return responsePromise;
  };

  // A API aceita 5 logins por e-mail+IP por minuto e a suíte inteira reusa adminA.
  // Em 429, espera o Retry-After que a própria API informa e tenta uma vez mais.
  let loginResponse = await submit();
  if (loginResponse.status() === 429) {
    const retryAfter = Number(loginResponse.headers()['retry-after'] ?? '60');
    const waitMs = (Number.isFinite(retryAfter) ? retryAfter : 60) * 1000 + 500;
    // A espera não pode estourar o tempo do próprio teste
    test.info().setTimeout(test.info().timeout + waitMs);
    await page.waitForTimeout(waitMs);
    loginResponse = await submit();
  }
  expect(loginResponse.status()).toBe(200);
  const session = LoginResponseSchema.parse(await loginResponse.json());

  await page.waitForURL(/\/admin(?:\?|$)/, { timeout: 15_000 });
  await expect(page.getByTestId('logout-button')).toBeVisible({ timeout: 15_000 });
  return session;
}

/**
 * Navega pelo menu lateral (rota do App Router no cliente), sem recarregar a página.
 * Evita um POST /auth/refresh por navegação, que conta no rate limit por IP da API.
 */
export async function navigateInShell(page: Page, href: string): Promise<void> {
  const url = new RegExp(`${href.replace(/\//g, '\\/')}$`);
  const direct = page.locator(`aside nav a[href="${href}"]`);
  if (await direct.count()) {
    await direct.first().click();
  } else {
    // Página irmã numa aba (Financeiro, Academia, Equipe): entra pelo item do menu que a contém e troca de aba
    await page.locator(`aside nav a[data-routes~="${href}"]`).first().click();
    const tab = page.locator(`nav[aria-label="Seções"] a[href="${href}"]`);
    await tab.waitFor({ timeout: 15_000 });
    await tab.click();
  }
  await page.waitForURL(url, { timeout: 15_000 });
}
