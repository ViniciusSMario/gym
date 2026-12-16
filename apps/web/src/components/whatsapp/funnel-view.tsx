'use client';

import { useCallback, useEffect, useState, type DragEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LEAD_STAGES, PERMISSIONS, type Lead, type LeadStage } from '@shapeiro/contracts';
import { Button, ChatIcon, PlusIcon, SkeletonBlock, TicketIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { leadsApi, whatsappApi } from '../../lib/api-crm';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard } from '../admin-shell';
import { FormAlert } from '../admin/form-alert';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState } from '../admin/page-states';
import { WhatsappTabs } from '../admin/section-tabs';
import { LeadDrawer } from './lead-drawer';
import { useCrmAccess } from './parts';

const copy = ptBR.crm.funnel;
/** Interessado parado esfria: depois disso o cartão avisa. */
const STALE_DAYS: Partial<Record<LeadStage, number>> = { NEW: 1, TALKING: 3, VISITED: 2 };
const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);

export const enrollHref = (lead: Pick<Lead, 'id' | 'memberId'>) => (lead.memberId ? `/admin/alunos/${lead.memberId}/plano` : `/admin/alunos/novo?interessado=${lead.id}`);

export function FunnelView() {
  const { canRead, canWrite, user, tz } = useCrmAccess();
  const canSell = hasPermission(user, PERMISSIONS.SUBSCRIPTIONS_WRITE);
  const router = useRouter();
  const wanted = useSearchParams().get('interessado');
  const loader = useCallback((signal?: AbortSignal) => leadsApi.board(signal), []);
  const board = useApiResource(loader, [], canRead);
  const [open, setOpen] = useState<{ lead: Lead | null; stage?: LeadStage } | null>(null);
  const [dragging, setDragging] = useState<Lead | null>(null);
  const [over, setOver] = useState<LeadStage | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const items = board.data?.items;

  useEffect(() => {
    const lead = wanted && items?.find((l) => l.id === wanted);
    if (lead) { setOpen({ lead }); router.replace('/admin/conversas/funil', { scroll: false }); }
  }, [wanted, items, router]);

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.CRM_READ} />;

  const move = async (lead: Lead, stage: LeadStage) => {
    if (lead.stage === stage || stage === 'WON' || lead.stage === 'WON') return;
    // Estas duas pedem um dado a mais: o dia da aula ou o motivo
    if ((stage === 'TRIAL' && !lead.trialAt) || stage === 'LOST') { setOpen({ lead, stage }); return; }
    setError(null);
    const before = board.data!;
    board.setData({ ...before, items: before.items.map((l) => (l.id === lead.id ? { ...l, stage, stageChangedAt: new Date().toISOString() } : l)) });
    try { await leadsApi.update(lead.id, { stage, ...(stage === 'TRIAL' ? { trialAt: lead.trialAt } : {}) }); } catch (err) { board.setData(before); setError(apiErrorFeedback(err).message); }
  };
  const chat = async (lead: Lead) => {
    setError(null);
    try { const c = await whatsappApi.start({ leadId: lead.id }); router.push(`/admin/conversas?c=${c.id}`); } catch (err) { setError(apiErrorFeedback(err).message); }
  };
  const month = board.data?.month;
  const closed = month ? month.won + month.lost : 0;

  return (
    <>
      <AdminPageHeader title={ptBR.crm.title} actions={canWrite && <Button variant="accent" leftIcon={<PlusIcon size={15} />} onClick={() => setOpen({ lead: null })} data-testid="lead-add">{copy.add}</Button>} />
      <WhatsappTabs />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      {error && <FormAlert message={error} />}
      {board.error && !board.data && <AdminErrorState error={board.error} onRetry={() => void board.reload()} />}
      {month && (
        <p className="text-[15px] text-[var(--shapeiro-ink-soft)]" data-testid="funnel-month">
          {copy.month}: <b className="tabular-nums text-[var(--shapeiro-ink)]">{month.arrived}</b> {copy.arrived}, <b className="tabular-nums text-[var(--shapeiro-positive)]">{month.won}</b> {copy.won}, <b className="tabular-nums text-[var(--shapeiro-ink)]">{month.lost}</b> {copy.lost}
          {closed > 0 && <> · <b className="tabular-nums text-[var(--shapeiro-ink)]">{Math.round((month.won / closed) * 100)}%</b> {copy.rate}</>}
        </p>
      )}
      <div className="shapeiro-scroll -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0" data-testid="funnel-board">
        {LEAD_STAGES.map((stage) => {
          const cards = (items ?? []).filter((l) => l.stage === stage);
          const droppable = dragging !== null && stage !== 'WON' && dragging.stage !== stage;
          return (
            <section key={stage} aria-label={ptBR.crm.stage[stage]} data-testid={`funnel-${stage}`}
              onDragOver={(e) => { if (droppable) { e.preventDefault(); setOver(stage); } }} onDragLeave={() => setOver((s) => (s === stage ? null : s))}
              onDrop={(e) => { e.preventDefault(); setOver(null); if (dragging) void move(dragging, stage); setDragging(null); }}
              className={`flex min-h-[420px] w-[272px] shrink-0 snap-start flex-col gap-2 rounded-[22px] p-2.5 transition-colors xl:w-auto xl:min-w-[172px] xl:flex-1 ${over === stage ? 'bg-[var(--shapeiro-tint-brand)]' : 'bg-[var(--shapeiro-tray)]'} ${dragging && stage === 'WON' ? 'opacity-50' : ''}`}>
              <h2 className="flex items-center justify-between px-2 pb-1 pt-1.5 font-display text-[16px] font-semibold text-[var(--shapeiro-ink)]">{ptBR.crm.stage[stage]}<span className="text-[14px] font-medium tabular-nums text-[var(--shapeiro-ink-muted)]">{cards.length}</span></h2>
              {!items && <SkeletonBlock className="h-24 w-full" rounded="card" />}
              {items && cards.length === 0 && <p className="px-2 py-3 text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.empty}</p>}
              {cards.map((l) => {
                const idle = daysSince(l.stageChangedAt); const limit = STALE_DAYS[stage];
                return (
                  <article key={l.id} draggable={canWrite && stage !== 'WON'} data-testid="lead-card" onDragStart={(e: DragEvent) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', l.id); setDragging(l); }}
                    onDragEnd={() => { setDragging(null); setOver(null); }}
                    className={`flex flex-col gap-2 rounded-[16px] bg-[var(--shapeiro-card)] p-3.5 ${canWrite && stage !== 'WON' ? 'cursor-grab active:cursor-grabbing' : ''} ${dragging?.id === l.id ? 'opacity-50' : ''}`}>
                    <button type="button" onClick={() => setOpen({ lead: l })} className="text-left text-[15px] font-semibold leading-tight text-[var(--shapeiro-ink)] hover:underline">{l.name}</button>
                    <p className="text-[13px] leading-snug text-[var(--shapeiro-ink-muted)]">{stage === 'LOST' ? l.lostReason : l.interest || ptBR.crm.source[l.source]}</p>
                    {stage === 'TRIAL' && l.trialAt && <p className="text-[13px] font-medium text-[var(--shapeiro-ink)]">{fillTemplate(copy.trialAt, { when: new Date(l.trialAt).toLocaleString('pt-BR', { timeZone: tz, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) })}</p>}
                    {limit !== undefined && idle >= limit && <p className="text-[13px] font-medium text-[var(--shapeiro-accent)]">{fillTemplate(copy.stale, { count: idle })}</p>}
                    {stage !== 'WON' && stage !== 'LOST' && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {canWrite && l.phone && <Button size="sm" variant="secondary" leftIcon={<ChatIcon size={13} />} onClick={() => void chat(l)}>{copy.chat}</Button>}
                        {canSell && (stage === 'TRIAL' || stage === 'VISITED') && <Button size="sm" variant="primary" leftIcon={<TicketIcon size={13} />} onClick={() => router.push(enrollHref(l))} data-testid="lead-enroll">{copy.enroll}</Button>}
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
      {open && (
        <LeadDrawer key={`${open.lead?.id ?? 'novo'}-${open.stage ?? ''}`} lead={open.lead} initialStage={open.stage} onClose={() => setOpen(null)}
          onSaved={() => { setOpen(null); setNotice(copy.saved); void board.reload(); }} onRemoved={() => { setOpen(null); setNotice(copy.removed); void board.reload(); }} />
      )}
    </>
  );
}
