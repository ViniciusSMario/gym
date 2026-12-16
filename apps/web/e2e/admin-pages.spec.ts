import { expect, test } from '@playwright/test';
import { ptBR } from '../src/i18n';
import {
  assertRealBackendReady,
  attachRuntimeMonitors,
  gotoHydrated,
  loginViaUi,
  PHASE0_E2E_USERS,
} from './helpers/phase0-e2e';

const pages = [
  // Início: o título é a saudação (Bom dia/Boa tarde/Boa noite, nome)
  ['/admin', /^(Bom dia|Boa tarde|Boa noite),/],
  ['/admin/organizacao', ptBR.admin.nav.organization],
  // Academia e Equipe são uma página com abas: o título é o da seção
  ['/admin/modulos', ptBR.admin.nav.organization],
  ['/admin/regras', ptBR.admin.nav.organization],
  ['/admin/usuarios', ptBR.admin.nav.users],
  ['/admin/perfis', ptBR.admin.nav.users],
  ['/admin/auditoria', ptBR.admin.nav.users],
] as const;

test('E2E-07: administrador abre todas as páginas do portal com a API real', async ({ page }) => {
  await assertRealBackendReady(page);
  const monitor = attachRuntimeMonitors(page);
  await loginViaUi(page, PHASE0_E2E_USERS.adminA);

  for (const [path, title] of pages) {
    await gotoHydrated(page, path);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByTestId('logout-button')).toBeVisible();
    monitor.assertClean();
  }
});
