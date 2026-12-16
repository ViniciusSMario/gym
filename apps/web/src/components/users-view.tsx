'use client';

import { useCallback, useMemo, useState } from 'react';
import { MODALITY_CATEGORY_LABELS, PERMISSIONS } from '@shapeiro/contracts';
import type { Role, User, UserStatus } from '@shapeiro/contracts';
import {
  BandCard,
  Button,
  EmptyState,
  FocusCard,
  InnerCard,
  PencilIcon,
  PlusIcon,
  RefreshIcon,
  StatusPill,
  UsersIcon,
} from '@shapeiro/ui';
import type { StatusTone } from '@shapeiro/ui';
import { ptBR } from '../i18n';
import { rolesApi, usersApi } from '../lib/api';
import { getInitials } from '../lib/format';
import { fillTemplate } from '../lib/i18n-format';
import { hasPermission } from '../lib/permissions';
import { useApiResource } from '../lib/use-api-resource';
import { AdminNoticeCard, useAdminShell } from './admin-shell';
import { AdminPageHeader } from './admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from './admin/page-states';
import { UserFormDrawer } from './admin/user-form-drawer';
import { useSession } from './session-provider';
import { TeamTabs } from './admin/section-tabs';

const STATUS_TONE: Record<UserStatus, StatusTone> = {
  ACTIVE: 'positive',
  INVITED: 'neutral',
  SUSPENDED: 'warning',
  INACTIVE: 'warning',
};

type DrawerState = { mode: 'create' } | { mode: 'edit'; user: User } | null;

export function UsersView() {
  const { user: me } = useSession();
  const { refreshTick } = useAdminShell();
  const copy = ptBR.admin.users;
  const canRead = hasPermission(me, PERMISSIONS.USERS_READ);
  const canCreate = hasPermission(me, PERMISSIONS.USERS_CREATE);
  const canUpdate = hasPermission(me, PERMISSIONS.USERS_UPDATE);
  const canReadRoles = hasPermission(me, PERMISSIONS.ROLES_READ);

  const usersLoader = useCallback((signal?: AbortSignal) => usersApi.list(signal), []);
  const rolesLoader = useCallback((signal?: AbortSignal) => rolesApi.list(signal), []);
  const users = useApiResource(usersLoader, [refreshTick], canRead);
  const roles = useApiResource<Role[]>(rolesLoader, [refreshTick], canRead && canReadRoles);

  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const roleById = useMemo(() => new Map((roles.data ?? []).map((role) => [role.id, role])), [roles.data]);
  const list = useMemo(
    () => [...(users.data ?? [])].sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR')),
    [users.data],
  );
  const activeCount = list.filter((item) => item.status === 'ACTIVE').length;

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.USERS_READ} />;

  const rolesError = !canReadRoles
    ? copy.rolesUnavailable
    : roles.error
      ? roles.error.message
      : null;

  const newUserButton = canCreate ? (
    <Button
      variant="primary"
      leftIcon={<PlusIcon size={15} />}
      onClick={() => setDrawer({ mode: 'create' })}
      data-testid="open-create-user-drawer"
    >
      {copy.newUser}
    </Button>
  ) : null;


  return (
    <>
      <AdminPageHeader
        title={ptBR.admin.nav.users}
        actions={
          <>
            <Button
              variant="secondary"
              leftIcon={<RefreshIcon size={15} />}
              onClick={() => {
                void users.reload();
                if (canReadRoles) void roles.reload();
              }}
              disabled={users.loading}
            >
              {ptBR.orgUnits.actions.refresh}
            </Button>
            {newUserButton}
          </>
        }
      />
      <TeamTabs />

      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}

      {users.loading && !users.data ? (
        <AdminLoadingState variant="table" />
      ) : users.error ? (
        <AdminErrorState error={users.error} onRetry={() => void users.reload()} />
      ) : (
        <BandCard>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.55fr_1fr]">
            <FocusCard
              eyebrow={copy.focusEyebrow}
              title={fillTemplate(copy.focusCount, { count: list.length })}
              subtitle={fillTemplate(copy.focusActive, { count: activeCount })}
              icon={<UsersIcon size={18} />}
            />
            <InnerCard className="flex flex-col gap-3">
              <h2 className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">
                {copy.summaryTitle}
              </h2>
              <dl className="grid grid-cols-2 gap-3 border-t border-[var(--shapeiro-border)] pt-3">
                {(Object.keys(STATUS_TONE) as UserStatus[]).map((statusKey) => (
                  <div key={statusKey}>
                    <dt className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.status[statusKey]}</dt>
                    <dd className="mt-1 font-display text-[23px] font-medium leading-none tabular-nums text-[var(--shapeiro-ink)]">
                      {list.filter((item) => item.status === statusKey).length}
                    </dd>
                  </div>
                ))}
              </dl>
            </InnerCard>
          </div>

          {list.length === 0 ? (
            <EmptyState
              title={copy.emptyTitle}
              description={copy.emptyDescription}
              icon={<UsersIcon size={20} />}
              action={newUserButton}
            />
          ) : (
            <InnerCard padding="none" className="overflow-x-auto">
              <table className="w-full border-collapse text-[14px]" data-testid="users-table">
                <thead>
                  <tr className="border-b border-[var(--shapeiro-border)] text-left text-[12px] font-medium text-[var(--shapeiro-ink-muted)]">
                    <th className="px-5 py-3.5">{copy.columns.name}</th>
                    <th className="px-5 py-3.5">{copy.columns.role}</th>
                    <th className="px-5 py-3.5">{copy.columns.status}</th>
                    {canUpdate && <th className="px-5 py-3.5 text-right">{copy.columns.actions}</th>}
                  </tr>
                </thead>
                <tbody>
                  {list.map((item) => {
                    const role = roleById.get(item.roleId);
                    return (
                      <tr
                        key={item.id}
                        className="border-b border-[var(--shapeiro-border)] transition-colors duration-150 last:border-b-0 hover:bg-[var(--shapeiro-hover)]"
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[12px] font-semibold text-[var(--shapeiro-ink)]">
                              {getInitials(item.displayName || item.fullName)}
                            </span>
                            <div className="min-w-0">
                              <p className="flex flex-wrap items-center gap-2 font-medium text-[var(--shapeiro-ink)]">
                                {item.fullName}
                                {item.id === me?.id && (
                                  <StatusPill tone="neutral" showDot={false}>
                                    {copy.you}
                                  </StatusPill>
                                )}
                              </p>
                              <p className="truncate text-[12px] text-[var(--shapeiro-ink-muted)]">{item.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-[var(--shapeiro-ink-soft)]">
                          {role?.name ?? (roles.loading ? ptBR.common.loading : copy.unknownRole)}
                          {item.specialties.length > 0 && (
                            <span className="mt-1 flex flex-wrap gap-1" data-testid="user-specialty-chips">
                              {item.specialties.map((c) => (
                                <span key={c} className="rounded-full bg-[var(--shapeiro-tint-sand)] px-2 py-0.5 text-[11px] font-medium text-[var(--shapeiro-tint-sand-ink)]">{MODALITY_CATEGORY_LABELS[c]}</span>
                              ))}
                              {item.crefNumber && <span className="rounded-full bg-[var(--shapeiro-field)] px-2 py-0.5 text-[11px] tabular-nums text-[var(--shapeiro-ink-muted)]">CREF {item.crefNumber}</span>}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <StatusPill tone={STATUS_TONE[item.status]}>{copy.status[item.status]}</StatusPill>
                        </td>
                        {canUpdate && (
                          <td className="px-5 py-3.5">
                            <div className="flex justify-end">
                              <Button
                                variant="ghost"
                                size="sm"
                                leftIcon={<PencilIcon size={14} />}
                                aria-label={fillTemplate(copy.editAria, { name: item.fullName })}
                                onClick={() => setDrawer({ mode: 'edit', user: item })}
                              >
                                {copy.edit}
                              </Button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </InnerCard>
          )}
        </BandCard>
      )}

      {me && (canCreate || canUpdate) && (
        <UserFormDrawer
          open={drawer !== null}
          user={drawer?.mode === 'edit' ? drawer.user : null}
          currentUserId={me.id}
          roles={roles.data}
          rolesError={rolesError}
          onClose={() => setDrawer(null)}
          onSaved={(mode) => {
            setDrawer(null);
            setNotice(mode === 'create' ? copy.createdNotice : copy.updatedNotice);
            void users.reload();
          }}
        />
      )}
    </>
  );
}
