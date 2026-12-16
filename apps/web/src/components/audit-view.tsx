'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { AuditLog, User } from '@shapeiro/contracts';
import {
  ActivityIcon,
  BandCard,
  Button,
  EmptyState,
  FocusCard,
  InnerCard,
  RefreshIcon,
  Select,
  ShieldIcon,
  StatusPill,
} from '@shapeiro/ui';
import type { StatusTone } from '@shapeiro/ui';
import { ptBR } from '../i18n';
import { auditApi, usersApi } from '../lib/api';
import { apiErrorFeedback } from '../lib/form-errors';
import { formatDateTime } from '../lib/format';
import { fillTemplate } from '../lib/i18n-format';
import { hasPermission } from '../lib/permissions';
import { useApiResource } from '../lib/use-api-resource';
import { useAdminShell } from './admin-shell';
import { FormAlert } from './admin/form-alert';
import { AdminPageHeader } from './admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from './admin/page-states';
import { useSession } from './session-provider';
import { TeamTabs } from './admin/section-tabs';

const PAGE_SIZE = 25;
type ActionKey = keyof typeof ptBR.admin.audit.actions;
const KNOWN_ACTIONS = Object.keys(ptBR.admin.audit.actions) as ActionKey[];

function actionLabel(action: string) {
  return (ptBR.admin.audit.actions as Record<string, string>)[action] ?? action;
}

function actionTone(action: string): StatusTone {
  if (action.startsWith('security.') || action.endsWith('.failed') || action.includes('reuse_detected')) return 'urgent';
  if (action.endsWith('.deactivated')) return 'warning';
  if (action.startsWith('auth.')) return 'neutral';
  return 'positive';
}

export function AuditView() {
  const { user } = useSession();
  const { refreshTick } = useAdminShell();
  const copy = ptBR.admin.audit;
  const canRead = hasPermission(user, PERMISSIONS.AUDIT_READ);
  const canReadUsers = hasPermission(user, PERMISSIONS.USERS_READ);

  const [action, setAction] = useState('');
  const loader = useCallback(
    (signal?: AbortSignal) => auditApi.list({ take: PAGE_SIZE, ...(action ? { action } : {}) }, signal),
    [action],
  );
  const firstPage = useApiResource(loader, [action, refreshTick], canRead);
  const usersLoader = useCallback((signal?: AbortSignal) => usersApi.list(signal), []);
  const users = useApiResource<User[]>(usersLoader, [refreshTick], canRead && canReadUsers);

  const [extra, setExtra] = useState<AuditLog[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  // Nova primeira página (filtro, atualização) reinicia a paginação por cursor.
  useEffect(() => {
    setExtra([]);
    setMoreError(null);
    setCursor(firstPage.data?.nextCursor ?? null);
  }, [firstPage.data]);

  const items = useMemo(() => [...(firstPage.data?.items ?? []), ...extra], [firstPage.data, extra]);
  const userName = useMemo(() => {
    const map = new Map((users.data ?? []).map((item) => [item.id, item.displayName || item.fullName]));
    return (id: string | null) => (id ? map.get(id) ?? id.slice(0, 10) : copy.system);
  }, [users.data, copy.system]);

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.AUDIT_READ} />;

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await auditApi.list({ take: PAGE_SIZE, cursor, ...(action ? { action } : {}) });
      setExtra((prev) => [...prev, ...page.items]);
      setCursor(page.nextCursor);
    } catch (err) {
      setMoreError(apiErrorFeedback(err).message);
    } finally {
      setLoadingMore(false);
    }
  };

  const latest = items[0];

  return (
    <>
      <AdminPageHeader
        title={ptBR.admin.nav.users}
        actions={
          <>
            <div className="w-[240px]">
              <Select
                aria-label={copy.filterLabel}
                value={action}
                onChange={(event) => setAction(event.target.value)}
                data-testid="audit-action-filter"
              >
                <option value="">{copy.filterAll}</option>
                {KNOWN_ACTIONS.map((key) => (
                  <option key={key} value={key}>
                    {copy.actions[key]}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              variant="secondary"
              leftIcon={<RefreshIcon size={15} />}
              onClick={() => void firstPage.reload()}
              disabled={firstPage.loading}
            >
              {ptBR.orgUnits.actions.refresh}
            </Button>
          </>
        }
      />
      <TeamTabs />

      {firstPage.loading && !firstPage.data ? (
        <AdminLoadingState variant="table" />
      ) : firstPage.error ? (
        <AdminErrorState error={firstPage.error} onRetry={() => void firstPage.reload()} />
      ) : (
        <BandCard aria-busy={firstPage.loading || undefined}>
          <FocusCard
            eyebrow={copy.focusEyebrow}
            title={latest ? actionLabel(latest.action) : copy.focusNone}
            subtitle={
              latest
                ? `${formatDateTime(latest.createdAt)} · ${userName(latest.actorUserId)}`
                : undefined
            }
            icon={<ShieldIcon size={18} />}
          >
            <p className="border-t border-[var(--shapeiro-focus-border)] pt-4 text-[12px] tabular-nums text-[var(--shapeiro-focus-muted)]">
              {fillTemplate(copy.shownCount, { count: items.length })}
            </p>
          </FocusCard>

          {items.length === 0 ? (
            <EmptyState title={copy.emptyTitle} description={copy.emptyDescription} icon={<ActivityIcon size={20} />} />
          ) : (
            <InnerCard padding="none" className="overflow-x-auto">
              <table className="w-full border-collapse text-[13px]" data-testid="audit-table">
                <thead>
                  <tr className="border-b border-[var(--shapeiro-border)] text-left text-[12px] font-medium text-[var(--shapeiro-ink-muted)]">
                    <th className="px-5 py-3.5">{copy.columns.when}</th>
                    <th className="px-5 py-3.5">{copy.columns.action}</th>
                    <th className="px-5 py-3.5">{copy.columns.resource}</th>
                    <th className="px-5 py-3.5">{copy.columns.actor}</th>
                    <th className="px-5 py-3.5">{copy.columns.origin}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((log) => (
                    <tr key={log.id} className="border-b border-[var(--shapeiro-border)] align-top last:border-b-0">
                      <td className="whitespace-nowrap px-5 py-3 tabular-nums text-[var(--shapeiro-ink-soft)]">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="px-5 py-3">
                        <StatusPill tone={actionTone(log.action)}>{actionLabel(log.action)}</StatusPill>
                        <p className="mt-1 text-[11px] text-[var(--shapeiro-ink-muted)]">{log.action}</p>
                      </td>
                      <td className="px-5 py-3 text-[var(--shapeiro-ink-soft)]">
                        <p>{log.resourceType}</p>
                        {log.resourceId && (
                          <p className="text-[11px] text-[var(--shapeiro-ink-muted)]" title={log.resourceId}>
                            {log.resourceId.slice(0, 12)}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3 text-[var(--shapeiro-ink)]">{userName(log.actorUserId)}</td>
                      <td className="px-5 py-3 text-[var(--shapeiro-ink-soft)]">
                        <p className="tabular-nums">{log.ipAddress ?? ptBR.common.notProvided}</p>
                        <details className="mt-1">
                          <summary className="cursor-pointer text-[12px] text-[var(--shapeiro-ink-muted)] hover:text-[var(--shapeiro-ink)]">
                            {copy.details}
                          </summary>
                          <dl className="mt-2 flex max-w-[320px] flex-col gap-1.5 text-[11px]">
                            {log.requestId && (
                              <div>
                                <dt className="text-[var(--shapeiro-ink-muted)]">{copy.requestId}</dt>
                                <dd className="break-all">{log.requestId}</dd>
                              </div>
                            )}
                            {log.userAgent && (
                              <div>
                                <dt className="text-[var(--shapeiro-ink-muted)]">{copy.userAgent}</dt>
                                <dd className="break-all">{log.userAgent}</dd>
                              </div>
                            )}
                            {log.metadata !== null && (
                              <div>
                                <dt className="text-[var(--shapeiro-ink-muted)]">{copy.metadata}</dt>
                                <dd>
                                  <pre className="whitespace-pre-wrap break-all rounded-[10px] bg-[var(--shapeiro-field)] p-2 font-mono text-[11px]">
                                    {JSON.stringify(log.metadata, null, 2)}
                                  </pre>
                                </dd>
                              </div>
                            )}
                          </dl>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </InnerCard>
          )}

          {moreError && <FormAlert message={moreError} />}

          {items.length > 0 && (
            <div className="flex justify-center">
              {cursor ? (
                <Button variant="secondary" onClick={() => void loadMore()} loading={loadingMore} data-testid="audit-load-more">
                  {loadingMore ? copy.loadingMore : copy.loadMore}
                </Button>
              ) : (
                <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.endOfList}</p>
              )}
            </div>
          )}
        </BandCard>
      )}
    </>
  );
}
