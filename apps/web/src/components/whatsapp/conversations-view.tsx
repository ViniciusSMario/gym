'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PERMISSIONS, type WaConversation, type WaConversationFilter, type WaConversationList } from '@shapeiro/contracts';
import { EmptyState, InboxIcon, SearchIcon, SkeletonBlock, StatusPill } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { WA_READ_EVENT, whatsappApi } from '../../lib/api-crm';
import { apiErrorFeedback } from '../../lib/form-errors';
import { accessTone, type AccessStatusKey } from '../../lib/ops-format';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied } from '../admin/page-states';
import { FormAlert } from '../admin/form-alert';
import { WhatsappTabs } from '../admin/section-tabs';
import { Avatar } from '../member/parts';
import { useDebounced } from '../ops/members-view';
import { ConversationThread } from './conversation-thread';
import { ConnectionNotice, shortWhen, useCrmAccess } from './parts';

const copy = ptBR.crm.inbox;
const FILTERS: WaConversationFilter[] = ['open', 'unread', 'mine', 'done'];
const POLL_MS = 5_000;

export function StatusTag({ c }: { c: WaConversation }) {
  if (c.accessStatus && c.accessStatus !== 'ACTIVE') {
    const status = c.accessStatus as AccessStatusKey;
    return <StatusPill tone={accessTone(status)} showDot={false}>{ptBR.ops.status[status]}</StatusPill>;
  }
  if (!c.memberId && c.leadStage) return <StatusPill tone="neutral" showDot={false}>{ptBR.crm.stage[c.leadStage]}</StatusPill>;
  return null;
}

export function ConversationsView() {
  const { canRead, canWrite, tz } = useCrmAccess();
  const router = useRouter();
  const selectedId = useSearchParams().get('c');
  const [filter, setFilter] = useState<WaConversationFilter>('open');
  const [search, setSearch] = useState('');
  const q = useDebounced(search).trim();
  const [list, setList] = useState<WaConversationList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const next = await whatsappApi.conversations(filter, q);
      if (mine === latest.current) { setList(next); setError(null); }
    } catch (err) { if (mine === latest.current) setError(apiErrorFeedback(err).message); }
  }, [filter, q]);

  useEffect(() => {
    if (!canRead) return;
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, POLL_MS);
    const now = () => void load();
    window.addEventListener(WA_READ_EVENT, now);
    return () => { window.clearInterval(timer); window.removeEventListener(WA_READ_EVENT, now); };
  }, [canRead, load]);

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.CRM_READ} />;
  const open = (id: string | null) => router.replace(id ? `/admin/conversas?c=${id}` : '/admin/conversas', { scroll: false });

  return (
    <div className="flex h-[calc(100dvh-104px)] min-h-[600px] flex-col gap-5">
      <div className={selectedId ? 'hidden lg:contents' : 'contents'}>
        <AdminPageHeader title={ptBR.crm.title} />
        <WhatsappTabs />
      </div>
      <ConnectionNotice />
      {error && <FormAlert message={error} />}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-[26px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] lg:grid-cols-[340px_minmax(0,1fr)]">
        <section aria-label={ptBR.crm.tabs.inbox} className={`min-h-0 flex-col border-[var(--shapeiro-border)] lg:flex lg:border-r ${selectedId ? 'hidden' : 'flex'}`}>
          <div className="flex flex-col gap-3 p-3.5">
            <label className="flex h-11 items-center gap-2.5 rounded-[var(--shapeiro-radius-control)] bg-[var(--shapeiro-field)] px-3.5">
              <SearchIcon size={16} className="shrink-0 text-[var(--shapeiro-ink-muted)]" />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={copy.search} aria-label={copy.search} data-testid="wa-search"
                className="h-full w-full bg-transparent text-[14.5px] text-[var(--shapeiro-ink)] outline-none placeholder:text-[var(--shapeiro-ink-muted)]" />
            </label>
            <div role="tablist" className="flex flex-wrap gap-1">
              {FILTERS.map((f) => (
                <button key={f} type="button" role="tab" aria-selected={filter === f && !q} onClick={() => { setFilter(f); setSearch(''); setList(null); }} data-testid={`wa-filter-${f}`}
                  className={`h-8 rounded-full px-2.5 text-[13px] font-medium ${filter === f && !q ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
                  {copy.filters[f]}{f === 'unread' && list?.counts.unread ? <span className="ml-1.5 tabular-nums opacity-70">{list.counts.unread}</span> : null}
                </button>
              ))}
            </div>
          </div>
          <ul className="shapeiro-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-3" data-testid="wa-list">
            {!list && [0, 1, 2, 3].map((i) => <li key={i} className="p-2"><SkeletonBlock className="h-14 w-full" rounded="card" /></li>)}
            {list?.items.length === 0 && <li className="px-3 py-8 text-center text-[14px] text-[var(--shapeiro-ink-muted)]">{q ? copy.empty.search : copy.empty[filter]}</li>}
            {list?.items.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => open(c.id)} aria-current={c.id === selectedId ? 'true' : undefined} data-testid="wa-conversation" data-unread={c.unread}
                  className={`flex w-full items-center gap-3 rounded-[16px] px-2.5 py-2.5 text-left ${c.id === selectedId ? 'bg-[var(--shapeiro-field)]' : 'hover:bg-[var(--shapeiro-hover)]'}`}>
                  <Avatar name={c.name} size={42} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={`truncate text-[14.5px] text-[var(--shapeiro-ink)] ${c.unread ? 'font-semibold' : 'font-medium'}`}>{c.name}</span>
                      <span className={`shrink-0 text-[12px] tabular-nums ${c.unread ? 'font-semibold text-[var(--shapeiro-accent)]' : 'text-[var(--shapeiro-ink-muted)]'}`}>{shortWhen(c.lastMessageAt, tz)}</span>
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2">
                      <span className={`truncate text-[13px] ${c.unread ? 'text-[var(--shapeiro-ink)]' : 'text-[var(--shapeiro-ink-muted)]'}`}>{c.lastFromMe && c.lastPreview ? copy.you : ''}{c.lastPreview ?? copy.noMessages}</span>
                      {c.unread > 0 ? <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-accent)] px-1.5 text-[12px] font-semibold tabular-nums text-white">{c.unread}</span> : <StatusTag c={c} />}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {list?.hasMore && <li className="px-3 py-3 text-center text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.more}</li>}
          </ul>
        </section>
        <div className={`min-h-0 min-w-0 ${selectedId ? 'block' : 'hidden lg:block'}`}>
          {selectedId ? <ConversationThread key={selectedId} id={selectedId} canWrite={canWrite} tz={tz} onBack={() => open(null)} onChanged={() => void load()} />
            : <div className="grid h-full place-items-center p-6"><EmptyState icon={<InboxIcon size={20} />} title={copy.pickTitle} description={copy.pickDescription} /></div>}
        </div>
      </div>
    </div>
  );
}
