'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { PERMISSIONS, type UpdateWaConversationInput, type WaConversation } from '@shapeiro/contracts';
import { Button, ChevronLeftIcon, Select, SkeletonBlock, StatusPill } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { whatsappApi } from '../../lib/api-crm';
import { accessTone, brDate, formatCents, isoToBrDate, type AccessStatusKey } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { enrollHref } from './funnel-view';
import { LeadDrawer } from './lead-drawer';
import { useCrmAccess } from './parts';

const copy = ptBR.crm.context;
const primary = 'inline-flex h-10 items-center justify-center rounded-full bg-[var(--shapeiro-ink)] px-4 text-[14px] font-medium text-[var(--shapeiro-card)] hover:opacity-90';
const secondary = 'inline-flex h-10 items-center justify-center rounded-full bg-[var(--shapeiro-field)] px-4 text-[14px] font-medium text-[var(--shapeiro-ink)] hover:bg-[var(--shapeiro-hover)]';

/** Quem está do outro lado: plano, dívida e última visita sem sair da conversa. */
export function ContextPanel({ conversation, canWrite, tz, className, onBack, onPatch, onLead }: {
  conversation: WaConversation; canWrite: boolean; tz: string; className: string; onBack: () => void; onPatch: (input: UpdateWaConversationInput) => Promise<void>; onLead: () => void;
}) {
  const { user } = useCrmAccess();
  const loader = useCallback((signal?: AbortSignal) => whatsappApi.context(conversation.id, signal), [conversation.id]);
  const context = useApiResource(loader, [conversation.id, conversation.memberId, conversation.leadId, conversation.leadStage]);
  const teamLoader = useCallback((signal?: AbortSignal) => whatsappApi.team(signal), []);
  const team = useApiResource(teamLoader, []);
  const [adding, setAdding] = useState(false);
  const canSell = hasPermission(user, PERMISSIONS.SUBSCRIPTIONS_WRITE);
  const canCharge = hasPermission(user, PERMISSIONS.FINANCE_WRITE);
  const { reload } = context;
  // Pagou enquanto a conversa estava aberta: o "em aberto" não pode ficar velho
  useEffect(() => { const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void reload(); }, 20_000); return () => window.clearInterval(timer); }, [reload]);
  const c = context.data;
  const line = (label: string, value: ReactNode) => <div className="flex items-baseline justify-between gap-3 text-[14px]"><dt className="text-[var(--shapeiro-ink-muted)]">{label}</dt><dd className="text-right font-medium text-[var(--shapeiro-ink)]">{value}</dd></div>;

  return (
    <aside aria-label={copy.title} data-testid="wa-context" className={`shapeiro-scroll h-full min-h-0 flex-col gap-5 overflow-y-auto border-[var(--shapeiro-border)] p-5 xl:border-l ${className}`}>
      <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-[14px] font-medium text-[var(--shapeiro-ink-soft)] xl:hidden"><ChevronLeftIcon size={15} /> {conversation.name}</button>
      {!c ? <SkeletonBlock className="h-48 w-full" rounded="card" /> : c.member ? (
        <section className="flex flex-col gap-4">
          <div className="flex flex-col items-start gap-2">
            <h2 className="font-display text-[20px] font-semibold leading-tight tracking-[-0.01em] text-[var(--shapeiro-ink)]">{c.member.name}</h2>
            <StatusPill tone={accessTone(c.member.status as AccessStatusKey)}>{ptBR.ops.status[c.member.status as AccessStatusKey]}</StatusPill>
          </div>
          <dl className="flex flex-col gap-2">
            {line(copy.plan, c.member.planName ?? '—')}
            {c.member.dueDate && line(copy.due, brDate(c.member.dueDate))}
            {line(copy.lastVisit, c.member.lastVisitAt ? isoToBrDate(c.member.lastVisitAt, tz) : copy.never)}
          </dl>
          {canCharge && (
            <div className={`rounded-[16px] p-3.5 ${c.member.openCharges.length ? 'bg-[var(--shapeiro-tint-rose)]' : 'bg-[var(--shapeiro-field)]'}`} data-testid="wa-context-charges">
              <p className="text-[13px] font-semibold text-[var(--shapeiro-ink)]">{c.member.openCharges.length ? copy.charges : copy.noCharges}</p>
              {c.member.openCharges.map((x) => <p key={x.id} className="mt-1.5 flex items-baseline justify-between gap-2 text-[14px] text-[var(--shapeiro-ink)]"><span>{brDate(x.dueDate)}</span><b className="tabular-nums">{formatCents(x.amountCents)}</b></p>)}
            </div>
          )}
          <div className="flex flex-col gap-2">
            {canCharge && c.member.openCharges.length > 0 && <Link href={`/admin/alunos/${c.member.id}?aba=financeiro`} className={primary}>{copy.receive}</Link>}
            {canSell && !c.member.planName && <Link href={`/admin/alunos/${c.member.id}/plano`} className={primary}>{copy.sell}</Link>}
            <Link href={`/admin/alunos/${c.member.id}`} className={secondary} data-testid="wa-open-member">{copy.member}</Link>
          </div>
        </section>
      ) : c.lead ? (
        <section className="flex flex-col gap-4">
          <div className="flex flex-col items-start gap-2"><h2 className="font-display text-[20px] font-semibold leading-tight tracking-[-0.01em] text-[var(--shapeiro-ink)]">{c.lead.name}</h2><StatusPill tone="neutral">{ptBR.crm.stage[c.lead.stage]}</StatusPill></div>
          {c.lead.interest && <p className="text-[14px] text-[var(--shapeiro-ink)]">{c.lead.interest}</p>}
          {c.lead.notes && <p className="whitespace-pre-wrap text-[14px] text-[var(--shapeiro-ink-soft)]">{c.lead.notes}</p>}
          <div className="flex flex-col gap-2">
            {canSell && <Link href={enrollHref(c.lead)} className={primary} data-testid="wa-enroll">{copy.enroll}</Link>}
            <Link href={`/admin/conversas/funil?interessado=${c.lead.id}`} className={secondary}>{copy.openLead}</Link>
          </div>
        </section>
      ) : (
        <section className="flex flex-col items-start gap-3"><p className="text-[14.5px] text-[var(--shapeiro-ink-soft)]">{copy.stranger}</p>{canWrite && <Button variant="secondary" onClick={() => setAdding(true)}>{copy.addLead}</Button>}</section>
      )}
      {canWrite && (
        <Select label={copy.assigned} value={conversation.assigned?.id ?? ''} onChange={(e) => void onPatch({ assignedUserId: e.target.value || null })} data-testid="wa-assigned">
          <option value="">{copy.nobody}</option>
          {(team.data ?? (conversation.assigned ? [conversation.assigned] : [])).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      )}
      {conversation.optedOut && (
        <div className="flex flex-col items-start gap-2 text-[14px] text-[var(--shapeiro-ink-soft)]"><p>{copy.optedOut}</p>{canWrite && <Button size="sm" variant="ghost" onClick={() => void onPatch({ optedOut: false })}>{copy.optIn}</Button>}</div>
      )}
      {adding && <LeadDrawer lead={null} preset={{ name: conversation.name, phone: conversation.phone, source: 'WHATSAPP' }} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void reload(); onLead(); }} />}
    </aside>
  );
}
