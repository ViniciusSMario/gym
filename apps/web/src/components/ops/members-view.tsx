'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { MemberDisplayStatusSchema, PERMISSIONS, type MemberDisplayStatus } from '@shapeiro/contracts';
import {
  BandCard, Button, EmptyState, InnerCard, Pagination, PlusIcon, SearchIcon, StatTile, StatusPill, UploadIcon,
  type MachineName, type StatTint,
} from '@shapeiro/ui';
import { Avatar } from '../member/parts';
import { ptBR } from '../../i18n';
import { membersApi } from '../../lib/api-ops';
import { fillTemplate } from '../../lib/i18n-format';
import { accessTone, brDate, formatCpf, formatPhone } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard, useAdminShell } from '../admin-shell';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { useSession } from '../session-provider';
import { PendingCertificatesBanner } from '../documents/certificate-review';
import { MemberFormDrawer } from './member-form-drawer';

const copy = ptBR.ops.members;
const PAGE_SIZE = 25;

/** Cartões de resumo da lista (também filtram). Congelado, cancelado e bloqueado entram em "Outros". */
const STATUS_TILES: Array<{ status: MemberDisplayStatus; tint: StatTint; art: MachineName }> = [
  { status: 'ACTIVE', tint: 'dark', art: 'kettlebell' },
  { status: 'PAST_DUE', tint: 'rose', art: 'stopwatch' },
  { status: 'GRACE', tint: 'brand', art: 'jumpRope' },
  { status: 'NO_PLAN', tint: 'sand', art: 'box' },
];

/** Atraso curto na busca para não consultar a API a cada tecla. */
export function useDebounced<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function MembersView() {
  const router = useRouter();
  const { user } = useSession();
  const { refreshTick } = useAdminShell();
  const canRead = hasPermission(user, PERMISSIONS.MEMBERS_READ);
  const canWrite = hasPermission(user, PERMISSIONS.MEMBERS_WRITE);
  const canSell = hasPermission(user, PERMISSIONS.SUBSCRIPTIONS_WRITE);
  const params = useSearchParams();
  const fromUrl = MemberDisplayStatusSchema.safeParse(params.get('situacao'));
  const status = fromUrl.success ? fromUrl.data : undefined;
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const q = useDebounced(search);

  useEffect(() => setPage(1), [q, status]);
  const loader = useCallback((signal?: AbortSignal) => membersApi.list({ q, page, pageSize: PAGE_SIZE, status }, signal), [q, page, status]);
  const members = useApiResource(loader, [q, page, status, refreshTick], canRead);
  const setStatus = (next: MemberDisplayStatus | undefined) =>
    router.replace(next ? `/admin/alunos?situacao=${next}` : '/admin/alunos', { scroll: false });

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.MEMBERS_READ} />;

  const data = members.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  // Aluno novo entra já no plano (dados → plano → pagamento); sem permissão de vender, só o cadastro.
  const canImport = canWrite && canSell && hasPermission(user, PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE);
  const importButton = canImport ? (
    <Button leftIcon={<UploadIcon size={15} />} data-testid="open-import-members" onClick={() => router.push('/admin/alunos/importar')}>{copy.import}</Button>
  ) : null;
  const newButton = canWrite ? (
    <Button variant="primary" leftIcon={<PlusIcon size={15} />} data-testid="open-create-member"
      onClick={() => (canSell ? router.push('/admin/alunos/novo') : setCreating(true))}>
      {copy.newMember}
    </Button>
  ) : null;

  return (
    <>
      <AdminPageHeader
        title={copy.title}
        actions={<>{importButton}{newButton}</>}
      />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}

      <PendingCertificatesBanner />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" data-testid="members-summary">
        {STATUS_TILES.map((t) => (
          <StatTile key={t.status} tint={t.tint} art={t.art} label={copy.statusTiles[t.status]}
            value={data ? String(data.counts[t.status] ?? 0) : '–'} hint={status === t.status ? copy.filtering : copy.tapToFilter}
            active={status === t.status} onClick={() => setStatus(status === t.status ? undefined : t.status)} testId={`members-tile-${t.status}`} />
        ))}
      </div>

      <BandCard>
        {status && (
          <div className="flex items-center gap-2 text-[13px] text-[var(--shapeiro-ink-soft)]" data-testid="members-filter">
            <StatusPill tone={accessTone(status)}>{ptBR.ops.status[status]}</StatusPill>
            <button type="button" className="underline underline-offset-2 hover:text-[var(--shapeiro-ink)]" onClick={() => setStatus(undefined)}>{copy.clearFilter}</button>
          </div>
        )}
        <label className="flex h-11 items-center gap-2.5 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 focus-within:border-[var(--shapeiro-border-strong)]">
          <SearchIcon size={16} className="shrink-0 text-[var(--shapeiro-ink-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={copy.searchPlaceholder}
            aria-label={copy.searchPlaceholder}
            className="h-full w-full bg-transparent text-[14px] text-[var(--shapeiro-ink)] outline-none placeholder:text-[var(--shapeiro-ink-muted)]"
            data-testid="members-search"
          />
        </label>

        {members.loading && !data ? (
          <AdminLoadingState variant="table" />
        ) : members.error ? (
          <AdminErrorState error={members.error} onRetry={() => void members.reload()} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState title={status ? copy.emptyFiltered : copy.emptyTitle} description={status ? copy.emptyFilteredHint : copy.emptyDescription} art="kettlebell" />
        ) : (
          <>
            <InnerCard padding="none" className="overflow-x-auto">
              <table className="w-full border-collapse text-[14px]" data-testid="members-table">
                <thead>
                  <tr className="border-b border-[var(--shapeiro-border)] text-left text-[12px] font-medium text-[var(--shapeiro-ink-muted)]">
                    <th className="px-5 py-3.5">{copy.columns.name}</th>
                    <th className="hidden px-5 py-3.5 md:table-cell">{copy.columns.contact}</th>
                    <th className="hidden px-5 py-3.5 sm:table-cell">{copy.columns.plan}</th>
                    <th className="hidden px-5 py-3.5 lg:table-cell">{copy.columns.due}</th>
                    <th className="px-5 py-3.5">{copy.columns.status}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((m) => (
                    <tr
                      key={m.id}
                      onClick={() => router.push(`/admin/alunos/${m.id}`)}
                      className="cursor-pointer border-b border-[var(--shapeiro-border)] transition-colors duration-150 last:border-b-0 hover:bg-[var(--shapeiro-hover)]"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <Avatar name={m.socialName || m.fullName} size={34} />
                          <div className="min-w-0">
                            <Link href={`/admin/alunos/${m.id}`} className="font-medium text-[var(--shapeiro-ink)]" onClick={(e) => e.stopPropagation()}>
                              {m.socialName || m.fullName}
                            </Link>
                            {m.documentNumber && <p className="mt-0.5 hidden text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)] md:block">{formatCpf(m.documentNumber)}</p>}
                            {m.phone && <p className="mt-0.5 whitespace-nowrap text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)] md:hidden">{formatPhone(m.phone)}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap px-5 py-3.5 tabular-nums text-[var(--shapeiro-ink-soft)] md:table-cell">{m.phone ? formatPhone(m.phone) : m.email || ptBR.common.notProvided}</td>
                      <td className="hidden px-5 py-3.5 text-[var(--shapeiro-ink-soft)] sm:table-cell">{m.access.planName ?? '—'}</td>
                      <td className="hidden px-5 py-3.5 tabular-nums text-[var(--shapeiro-ink-soft)] lg:table-cell">{brDate(m.access.dueDate)}</td>
                      <td className="px-5 py-3.5">
                        <StatusPill tone={accessTone(m.access.status)} title={m.access.reason}>{ptBR.ops.status[m.access.status]}</StatusPill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </InnerCard>
            <Pagination page={page} pages={pages} onPage={setPage} summary={fillTemplate(copy.total, { count: data.total })} />
          </>
        )}
      </BandCard>

      <MemberFormDrawer
        open={creating && canWrite}
        onClose={() => setCreating(false)}
        onSaved={(member) => {
          setCreating(false);
          setNotice(ptBR.ops.memberForm.created);
          router.push(`/admin/alunos/${member.id}`);
        }}
      />
    </>
  );
}
