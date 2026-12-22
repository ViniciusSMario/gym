'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { Charge, ChargeListResponse } from '@shapeiro/contracts';
import { BandCard, Button, EmptyState, InnerCard, Pagination, SearchIcon, SkeletonBlock, StatTile, type MachineName, type StatTint } from '@shapeiro/ui';
import { Avatar } from '../member/parts';
import { ptBR } from '../../i18n';
import { financeApi } from '../../lib/api-ops';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, formatCents, isoToBrDate } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard } from '../admin-shell';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState } from '../admin/page-states';
import { useDebounced } from '../ops/members-view';
import { useSession } from '../session-provider';
import { MyDayPanel } from './cash-view';
import { ChargeDrawer, ChargeStatusPill } from './finance-ui';

const copy = ptBR.ops.finance.charges;
type Tab = 'open' | 'overdue' | 'pix' | 'paid' | 'all';
const TABS: Tab[] = ['overdue', 'open', 'pix', 'paid', 'all'];
const PAGE = 20;
const isTab = (v: string | null): v is Tab => TABS.includes(v as Tab);
const SUMMARY: Array<{ tab: Exclude<Tab, 'all' | 'pix'>; tint: StatTint; art: MachineName }> = [
  { tab: 'overdue', tint: 'rose', art: 'stopwatch' },
  { tab: 'open', tint: 'brand', art: 'plate' },
  { tab: 'paid', tint: 'sand', art: 'kettlebell' },
];

export function ChargesView() {
  const { user } = useSession();
  const allowed = hasPermission(user, PERMISSIONS.FINANCE_WRITE);
  const router = useRouter();
  const params = useSearchParams();
  const tabParam = params.get('aba');
  const tab: Tab = isTab(tabParam) ? tabParam : 'overdue';
  const setTab = (next: Tab) => router.replace(next === 'overdue' ? '/admin/mensalidades' : `/admin/mensalidades?aba=${next}`, { scroll: false });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Charge | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const q = useDebounced(search);

  useEffect(() => setPage(1), [tab, q]);
  const loader = useCallback((signal?: AbortSignal) => financeApi.charges({ status: tab, q: q.trim() || undefined, page, pageSize: PAGE }, signal), [tab, q, page]);
  const list = useApiResource<ChargeListResponse>(loader, [tab, q, page], allowed);
  const pages = list.data ? Math.max(1, Math.ceil(list.data.totalItems / PAGE)) : 1;
  // Resumo dos cartões: só o total de cada situação (uma linha por consulta)
  const summaryLoader = useCallback(async (signal?: AbortSignal) => {
    const tabs = [...SUMMARY.map((s) => s.tab), 'pix' as const];
    const all = await Promise.all(tabs.map((status) => financeApi.charges({ status, pageSize: 1 }, signal)));
    return Object.fromEntries(tabs.map((key, i) => [key, { count: all[i]!.totalItems, cents: all[i]!.totalCents }])) as Record<string, { count: number; cents: number }>;
  }, []);
  const summary = useApiResource(summaryLoader, [notice], allowed);

  if (!allowed) return <AdminAccessDenied permission={PERMISSIONS.FINANCE_WRITE} />;
  const tz = list.data?.timezone;
  const pixCount = summary.data?.pix?.count ?? 0;
  // A aba só aparece quando tem aviso para conferir (ou quando já se está nela)
  const tabs = TABS.filter((value) => value !== 'pix' || pixCount > 0 || tab === 'pix');

  return (
    <>
      <AdminPageHeader title={copy.title} />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      <MyDayPanel refreshKey={notice} onNotice={setNotice} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="charges-summary">
        {SUMMARY.map((s) => {
          const v = summary.data?.[s.tab];
          return (
            <StatTile key={s.tab} tint={s.tint} art={s.art} label={copy.tabs[s.tab]} active={tab === s.tab} onClick={() => setTab(s.tab)}
              value={v ? formatCents(v.cents) : '–'} hint={v ? fillTemplate(copy.summaryCount, { count: v.count }) : undefined} testId={`charges-tile-${s.tab}`} />
          );
        })}
      </div>
      {pixCount > 0 && tab !== 'pix' && (
        <InnerCard padding="sm" className="flex flex-wrap items-center justify-between gap-3" data-testid="charges-pix-notice">
          <p className="text-[14px] text-[var(--shapeiro-ink)]">{fillTemplate(copy.pixNotice, { count: pixCount })}</p>
          <Button size="sm" onClick={() => setTab('pix')} data-testid="charges-pix-check">{copy.pixCheck}</Button>
        </InnerCard>
      )}
      <BandCard>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label={copy.title} className="flex flex-wrap gap-1 rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] p-1">
            {tabs.map((value) => (
              <button key={value} type="button" role="tab" aria-selected={tab === value} data-testid={`charges-tab-${value}`}
                onClick={() => setTab(value)}
                className={`h-9 rounded-full px-4 text-[13px] font-medium transition-colors ${tab === value
                  ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
                {copy.tabs[value]}
              </button>
            ))}
          </div>
          {list.data && (
            <p className="text-[13px] tabular-nums text-[var(--shapeiro-ink-muted)]" data-testid="charges-total">
              {fillTemplate(copy.total, { count: list.data.totalItems, total: formatCents(list.data.totalCents) })}
            </p>
          )}
        </div>
        <label className="flex h-11 items-center gap-2.5 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 focus-within:border-[var(--shapeiro-border-strong)]">
          <SearchIcon size={16} className="shrink-0 text-[var(--shapeiro-ink-muted)]" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={copy.search} aria-label={copy.search}
            className="h-full w-full bg-transparent text-[14px] text-[var(--shapeiro-ink)] outline-none placeholder:text-[var(--shapeiro-ink-muted)]" />
        </label>

        {list.error && !list.data ? <AdminErrorState error={list.error} onRetry={() => void list.reload()} />
          : !list.data ? (
            <div className="flex flex-col gap-2">{[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} className="h-16" />)}</div>
          ) : list.data.items.length === 0 ? (
            <EmptyState title={copy.empty[tab]} description={copy.emptyHint} art={tab === 'paid' ? 'plate' : 'stopwatch'} />
          ) : (
            <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)] overflow-hidden rounded-[22px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)]">
              {list.data.items.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid="charge-row">
                  <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={c.memberName} size={36} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <Link href={`/admin/alunos/${c.memberId}`} className="font-medium text-[var(--shapeiro-ink)] hover:underline">{c.memberName}</Link>
                      <ChargeStatusPill charge={c} />
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-[var(--shapeiro-ink-muted)]">
                      {c.description} · {c.status === 'PAID' && c.paidAt ? fillTemplate(copy.paidOn, { date: isoToBrDate(c.paidAt, tz) }) : fillTemplate(copy.due, { date: brDate(c.dueDate) })}
                    </p>
                  </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-display text-[17px] font-medium tabular-nums tracking-[-0.01em] text-[var(--shapeiro-ink)]">{formatCents(c.amountCents)}</span>
                    <Button size="sm" variant={c.status === 'OPEN' ? 'primary' : 'secondary'} onClick={() => setSelected(c)} data-testid="charge-open">
                      {c.status === 'OPEN' ? copy.receive : copy.details}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        {list.data && <Pagination page={page} pages={pages} onPage={setPage} />}
      </BandCard>
      <ChargeDrawer charge={selected} timeZone={tz} onClose={() => setSelected(null)}
        onChanged={(_, message) => { setSelected(null); setNotice(message); void list.reload(); }} />
    </>
  );
}
