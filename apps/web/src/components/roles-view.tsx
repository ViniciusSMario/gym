'use client';

import { useCallback, useMemo } from 'react';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { Role } from '@shapeiro/contracts';
import { BandCard, InnerCard, ShieldIcon, StatusPill } from '@shapeiro/ui';
import { ptBR } from '../i18n';
import { rolesApi, usersApi } from '../lib/api';
import { fillTemplate } from '../lib/i18n-format';
import { hasPermission } from '../lib/permissions';
import { useApiResource } from '../lib/use-api-resource';
import { useAdminShell } from './admin-shell';
import { AdminPageHeader } from './admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from './admin/page-states';
import { useSession } from './session-provider';
import { TeamTabs } from './admin/section-tabs';

const copy = ptBR.ops.academy;

/** Ordem fixa dos perfis da academia única (ADR-007). */
const ROLE_ORDER = ['OWNER', 'INSTRUCTOR', 'RECEPTIONIST'];

/** Áreas do sistema, na linguagem da academia; só as que existem na versão gratuita. */
const AREAS: Array<{ label: string; keys: string[] }> = [
  { label: 'Regras da academia', keys: [PERMISSIONS.RULES_MANAGE] },
  { label: 'Equipe', keys: [PERMISSIONS.USERS_CREATE, PERMISSIONS.USERS_UPDATE] },
  { label: 'Dados da academia', keys: [PERMISSIONS.ORGANIZATION_UPDATE, PERMISSIONS.UNITS_UPDATE] },
  { label: 'Auditoria', keys: [PERMISSIONS.AUDIT_READ] },
  { label: 'Planos', keys: [PERMISSIONS.PLANS_WRITE] },
  { label: 'Aprovar descontos', keys: [PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE] },
  { label: 'Alunos', keys: [PERMISSIONS.MEMBERS_WRITE] },
  { label: 'Vender e cancelar planos', keys: [PERMISSIONS.SUBSCRIPTIONS_WRITE, PERMISSIONS.SUBSCRIPTIONS_CANCEL] },
  { label: 'Check-in', keys: [PERMISSIONS.ACCESS_CHECKIN] },
  { label: 'Treinos', keys: [PERMISSIONS.WORKOUTS_WRITE] },
  { label: 'Avaliações físicas', keys: [PERMISSIONS.ASSESSMENTS_WRITE] },
  { label: 'CrossFit', keys: [PERMISSIONS.CROSSFIT_WRITE] },
  { label: 'Mensalidades e fechamento do dia', keys: [PERMISSIONS.FINANCE_WRITE] },
];

function areasOf(role: Role): string[] {
  const owned = new Set<string>(role.permissions);
  return AREAS.filter((area) => area.keys.some((key) => owned.has(key))).map((area) => area.label);
}

export function RolesView() {
  const { user } = useSession();
  const { refreshTick } = useAdminShell();
  const canRead = hasPermission(user, PERMISSIONS.ROLES_READ);
  const canReadUsers = hasPermission(user, PERMISSIONS.USERS_READ);

  const loader = useCallback((signal?: AbortSignal) => rolesApi.list(signal), []);
  const roles = useApiResource(loader, [refreshTick], canRead);
  const usersLoader = useCallback((signal?: AbortSignal) => usersApi.list(signal), []);
  const users = useApiResource(usersLoader, [refreshTick], canRead && canReadUsers);

  const list = useMemo(() => [...(roles.data ?? [])].sort((a, b) => {
    const ia = ROLE_ORDER.indexOf(a.code); const ib = ROLE_ORDER.indexOf(b.code);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.name.localeCompare(b.name, 'pt-BR');
  }), [roles.data]);

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.ROLES_READ} />;

  return (
    <>
      <AdminPageHeader title={ptBR.admin.nav.users} />
      <TeamTabs />
      {roles.loading && !roles.data ? (
        <AdminLoadingState />
      ) : roles.error ? (
        <AdminErrorState error={roles.error} onRetry={() => void roles.reload()} />
      ) : (
        <BandCard>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2" data-testid="roles-list">
            {list.map((role) => {
              const count = users.data?.filter((u) => u.roleId === role.id).length;
              return (
                <InnerCard key={role.id} className="flex flex-col gap-3" data-testid="role-card">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink)]">
                        <ShieldIcon size={18} />
                      </span>
                      <div>
                        <h2 className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{role.name}</h2>
                        {role.description && <p className="mt-0.5 text-[13px] text-[var(--shapeiro-ink-muted)]">{role.description}</p>}
                      </div>
                    </div>
                    {count !== undefined && (
                      <StatusPill tone="neutral" showDot={false}>{fillTemplate(copy.profileUsers, { count })}</StatusPill>
                    )}
                  </div>
                  <div className="border-t border-[var(--shapeiro-border)] pt-3">
                    <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.profilePermissions}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {areasOf(role).map((area) => (
                        <span key={area} className="rounded-full bg-[var(--shapeiro-field)] px-2.5 py-1 text-[12px] text-[var(--shapeiro-ink-soft)]">{area}</span>
                      ))}
                    </div>
                  </div>
                </InnerCard>
              );
            })}
          </div>
        </BandCard>
      )}
    </>
  );
}
