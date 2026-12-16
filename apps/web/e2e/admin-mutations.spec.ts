import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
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

/**
 * Fase 0 — mutações do Portal Administrativo contra API e PostgreSQL reais (sem mocks).
 * Os dados criados aqui ficam nas organizações de fixture, removidas pelo executor ao final.
 */

function apiResponse(page: Page, method: string, pathPattern: RegExp) {
  return page.waitForResponse(
    (res) => res.request().method() === method && pathPattern.test(new URL(res.url()).pathname),
    { timeout: 15_000 },
  );
}

test.describe('Edições no painel com adminA (E2E-08, E2E-11)', () => {
  // Um único login de adminA para os dois testes: o rate limit da API aceita
  // 5 tentativas de login por e-mail+IP por minuto e a suíte já usa adminA em outros specs.
  test.describe.configure({ mode: 'serial' });
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }, testInfo) => {
    const use = testInfo.project.use;
    context = await browser.newContext({
      baseURL: use.baseURL,
      locale: use.locale,
      timezoneId: use.timezoneId,
      viewport: use.viewport,
      userAgent: use.userAgent,
      deviceScaleFactor: use.deviceScaleFactor,
    });
    page = await context.newPage();
    await assertRealBackendReady(page);
    await loginViaUi(page, PHASE0_E2E_USERS.adminA);
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('E2E-08: adminA edita endereço e contato da academia no Início; persiste no reload e aparece na auditoria', async () => {
    const monitor = attachRuntimeMonitors(page);
    const suffix = Date.now().toString(36);
    const street = `Rua E2E ${suffix}, 100`;

    await navigateInShell(page, '/admin');
    await page.getByTestId('edit-academy-contact').click();
    const drawer = page.getByRole('dialog', { name: ptBR.ops.academy.contactTitle });
    await expect(drawer).toBeVisible();
    await drawer.getByLabel(ptBR.ops.academy.address).fill(street);
    await drawer.getByLabel(ptBR.ops.academy.city).fill('Campinas');
    await drawer.getByLabel(ptBR.ops.academy.state).fill('sp');
    const updated = apiResponse(page, 'PATCH', /\/units\/[^/]+$/);
    await drawer.getByTestId('academy-contact-submit').click();
    const updatedResponse = await updated;
    expect(updatedResponse.status()).toBe(200);
    expect(updatedResponse.request().postDataJSON()).toEqual({
      address: { addressLine1: street, neighborhood: null, postalCode: null, city: 'Campinas', state: 'SP', country: 'BR' },
    });
    const unitId = ((await updatedResponse.json()) as { id: string }).id;
    await expect(page.getByText(ptBR.ops.academy.saved)).toBeVisible();

    // Persistência real: recarrega e lê de novo da API
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('academy-card')).toContainText(`${street}, Campinas - SP`);

    // Auditoria registra a edição
    await navigateInShell(page, '/admin/auditoria');
    const unitEvents = page.getByTestId('audit-table').locator('tbody tr')
      .filter({ has: page.locator(`p[title="${unitId}"]`) });
    await expect(unitEvents.filter({ hasText: 'unit.updated' }).first()).toContainText(
      ptBR.admin.audit.actions['unit.updated'],
    );

    monitor.assertClean();
  });

  test('E2E-11: perfis são fixos e só leitura; adminA edita um usuário e a mudança persiste após reload', async () => {
    const monitor = attachRuntimeMonitors(page);
    const suffix = Date.now().toString(36);

    // Perfis: lista só de leitura, sem criar nem editar
    await navigateInShell(page, '/admin/perfis');
    const roles = page.getByTestId('roles-list');
    await expect(roles.getByTestId('role-card').first()).toBeVisible();
    await expect(roles.getByRole('button')).toHaveCount(0);

    // Usuário da equipe: novo nome completo
    await navigateInShell(page, '/admin/usuarios');
    const newName = `Staff Unidade A1 ${suffix}`;
    await page.getByRole('button', { name: 'Editar usuário Staff Unidade A1' }).click();
    const userDrawer = page.getByRole('dialog', { name: ptBR.admin.users.editDrawerTitle });
    await userDrawer.getByLabel(ptBR.admin.users.fields.fullName).fill(newName);
    const userUpdate = apiResponse(page, 'PATCH', /\/users\/[^/]+$/);
    await userDrawer.getByTestId('user-form-submit').click();
    const userResponse = await userUpdate;
    expect(userResponse.status()).toBe(200);
    // Staff A1 é um cadastro antigo com acesso restrito: ao salvar, passa a acessar a academia (ADR-007)
    expect(userResponse.request().postDataJSON()).toEqual({ fullName: newName, allUnitsAccess: true, unitIds: [] });
    await expect(page.getByText(ptBR.admin.users.updatedNotice)).toBeVisible();

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('users-table')).toContainText(newName);

    // A edição fica registrada na auditoria
    await navigateInShell(page, '/admin/auditoria');
    const auditTable = page.getByTestId('audit-table');
    await expect(auditTable.locator('tbody tr').filter({ hasText: 'user.updated' }).first()).toBeVisible();

    monitor.assertClean();
  });
});

test.describe('Permissões no painel (E2E-09)', () => {
  test.beforeEach(async ({ page }) => {
    await assertRealBackendReady(page);
  });

  test('E2E-09: viewerA (somente leitura) não vê ações de escrita e recebe acesso negado tratado', async ({
    page,
  }) => {
    const monitor = attachRuntimeMonitors(page);
    const writeRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/v1/') && !['GET', 'OPTIONS'].includes(req.method())) {
        if (!/\/auth\/(login|refresh|logout)$/.test(new URL(req.url()).pathname)) {
          writeRequests.push(`${req.method()} ${req.url()}`);
        }
      }
    });

    const session = await loginViaUi(page, PHASE0_E2E_USERS.viewerA);
    expect(session.user.permissions).not.toContain('units.update');

    // Menu mostra exatamente o que o perfil pode ler. O E2E-11 (rodado antes) pode ter
    // dado audit.read a este perfil, por isso a regra é conferida contra a sessão real.
    const nav = page.locator('aside nav');
    await expect(nav.getByRole('link', { name: ptBR.admin.nav.overview })).toBeVisible();
    await expect(nav.locator('a[href="/admin/unidades"]')).toHaveCount(0);
    // Equipe (Pessoas, Perfis de acesso, Histórico) aparece se o perfil lê ao menos uma das abas
    const teamPerms = ['users.read', 'roles.read', 'audit.read'];
    const seesTeam = teamPerms.some((perm) => session.user.permissions.includes(perm as never));
    await expect(nav.getByRole('link', { name: ptBR.admin.nav.users, exact: true })).toHaveCount(seesTeam ? 1 : 0);
    expect(session.user.permissions).not.toContain('users.read');
    expect(session.user.permissions).not.toContain('roles.read');

    // Início: vê a academia, mas não edita endereço e contato
    await navigateInShell(page, '/admin');
    await expect(page.getByTestId('academy-card')).toBeVisible();
    await expect(page.getByTestId('edit-academy-contact')).toHaveCount(0);

    // Organização e Módulos: sem edição; interruptores bloqueados
    await navigateInShell(page, '/admin/organizacao');
    await expect(page.getByRole('heading', { level: 1, name: ptBR.admin.nav.organization })).toBeVisible();
    await expect(page.getByTestId('edit-organization-profile')).toHaveCount(0);
    await expect(page.getByTestId('edit-organization-branding')).toHaveCount(0);

    await navigateInShell(page, '/admin/modulos');
    await expect(page.getByText(ptBR.admin.modules.readOnlyHint)).toBeVisible();
    const switches = page.locator('[role="switch"][aria-label^="Ativar ou desativar"]');
    await expect(switches.first()).toBeVisible();
    for (const element of await switches.all()) await expect(element).toBeDisabled();
    await expect(page.getByTestId('save-modules')).toHaveCount(0);

    // Rotas sem permissão por URL direta: mensagem tratada, sem tela quebrada
    for (const [path, permission] of [
      ['/admin/usuarios', 'users.read'],
      ['/admin/perfis', 'roles.read'],
      ['/admin/auditoria', 'audit.read'],
    ] as const) {
      if (session.user.permissions.includes(permission)) continue;
      await gotoHydrated(page, path);
      await expect(page.getByText(ptBR.admin.accessDenied.title)).toBeVisible();
      await expect(page.getByText(permission)).toBeVisible();
      await expect(page.getByTestId('logout-button')).toBeVisible();
    }

    // A API também nega a escrita direta (403 no envelope padrão), independentemente da interface
    const forbidden = await page.request.patch(`${E2E_API_BASE_URL}/units/${session.user.accessibleUnits[0]!.id}`, {
      headers: {
        Authorization: `Bearer ${session.tokens.accessToken}`,
        Origin: new URL(page.url()).origin,
      },
      data: { name: 'Bloqueada' },
      failOnStatusCode: false,
    });
    expect(forbidden.status()).toBe(403);
    expect(((await forbidden.json()) as { error?: { code?: string } }).error?.code).toBe('PERMISSION_DENIED');

    expect(writeRequests).toEqual([]);
    monitor.assertClean();
  });
});
