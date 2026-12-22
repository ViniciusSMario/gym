'use client';

import { PERMISSIONS } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { RouteTabs } from './route-tabs';

const t = ptBR.admin.sectionTabs;

/** Configurações → Academia: dados, regras e módulos numa página só. */
export function AcademyTabs() {
  return (
    <RouteTabs tabs={[
      { href: '/admin/organizacao', label: t.academyData, permission: PERMISSIONS.ORGANIZATION_READ, testId: 'academy-tab-data' },
      { href: '/admin/regras', label: t.academyRules, permission: PERMISSIONS.ORGANIZATION_READ, testId: 'academy-tab-rules' },
      { href: '/admin/organizacao/contrato', label: t.academyContract, permission: PERMISSIONS.CONTRACTS_READ, testId: 'academy-tab-contract' },
      { href: '/admin/modulos', label: t.academyModules, permission: PERMISSIONS.ORGANIZATION_READ, testId: 'academy-tab-modules' },
    ]} />
  );
}

/** Configurações → Equipe: pessoas, perfis de acesso e histórico. */
export function TeamTabs() {
  return (
    <RouteTabs tabs={[
      { href: '/admin/usuarios', label: t.teamPeople, permission: PERMISSIONS.USERS_READ, testId: 'team-tab-people' },
      { href: '/admin/perfis', label: t.teamRoles, permission: PERMISSIONS.ROLES_READ, testId: 'team-tab-roles' },
      { href: '/admin/auditoria', label: t.teamAudit, permission: PERMISSIONS.AUDIT_READ, testId: 'team-tab-audit' },
    ]} />
  );
}

/** Check-in → Catracas: quem entra agora e os aparelhos. */
export function CheckinTabs() {
  return (
    <RouteTabs tabs={[
      { href: '/admin/checkin', label: ptBR.turnstile.tabs.checkin, permission: PERMISSIONS.ACCESS_CHECKIN, testId: 'checkin-tab-entry' },
      { href: '/admin/checkin/catracas', label: ptBR.turnstile.tabs.devices, permission: PERMISSIONS.ORGANIZATION_UPDATE, testId: 'checkin-tab-devices' },
    ]} />
  );
}

/** WhatsApp: conversas, funil, avisos e conexão. */
export function WhatsappTabs() {
  const c = ptBR.crm.tabs;
  return (
    <RouteTabs tabs={[
      { href: '/admin/conversas', label: c.inbox, permission: PERMISSIONS.CRM_READ, testId: 'wa-tab-inbox' },
      { href: '/admin/conversas/funil', label: c.funnel, permission: PERMISSIONS.CRM_READ, testId: 'wa-tab-funnel' },
      { href: '/admin/conversas/avisos', label: c.automations, permission: PERMISSIONS.CRM_READ, testId: 'wa-tab-automations' },
      { href: '/admin/conversas/conexao', label: c.connection, permission: PERMISSIONS.CRM_READ, testId: 'wa-tab-connection' },
    ]} />
  );
}
