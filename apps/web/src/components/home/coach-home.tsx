'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { HOME_COACH_CODES, PERMISSIONS, percentChange, type HomeCheckIns, type HomeCoach, type HomeCoachCode } from '@shapeiro/contracts';
import { ActivityIcon, StatTile, UsersIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { whatsappApi } from '../../lib/api-crm';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useSession } from '../session-provider';
import { ChangePill, Empty, MemberLine, Pager, Panel, PanelHead, PillBars, TINT_INK, bigNumber, weekdayShort } from './home-parts';

const copy = ptBR.ops.home;
const PAGE = 8;
const TONE = {
  critical: 'bg-[var(--shapeiro-accent-bg)] text-[var(--shapeiro-accent)]',
  warning: 'bg-[var(--shapeiro-warning-bg)] text-[var(--shapeiro-warning)]',
  info: 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]',
} as const;
const ASSESS: HomeCoachCode[] = ['NO_ASSESSMENT', 'REASSESSMENT_DUE'];
const TRAIN: HomeCoachCode[] = ['NO_WORKOUT', 'WORKOUT_RENEWAL'];
const AWAY: HomeCoachCode[] = ['ABSENT', 'NEVER_CAME'];
const actionClass = 'shrink-0 rounded-full border border-[var(--shapeiro-border)] px-3 py-1.5 text-[12px] font-medium text-[var(--shapeiro-ink)] hover:bg-[var(--shapeiro-hover)] disabled:opacity-60';

export const alertText = (code: HomeCoachCode, days?: number) => fillTemplate(copy.code[code], { days: days ?? 0 });

/** Lista de quem precisa de atenção, com filtro por motivo, páginas de 8 e a ação certa para cada aluno. */
export function AttentionList({ coach, className = '', compact = false }: { coach: HomeCoach; className?: string; compact?: boolean }) {
  const { user } = useSession();
  const [filter, setFilter] = useState<HomeCoachCode | null>(null);
  const [page, setPage] = useState(1);
  const canAssess = hasPermission(user, PERMISSIONS.ASSESSMENTS_WRITE);
  const canChat = Boolean(user?.enabledModules.includes('crm')) && hasPermission(user, PERMISSIONS.CRM_WRITE);
  const router = useRouter();
  const [calling, setCalling] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const call = async (memberId: string) => {
    setCalling(memberId); setFailure(null);
    try { router.push(`/admin/conversas?c=${(await whatsappApi.start({ memberId })).id}`); } catch (err) { setFailure(apiErrorFeedback(err).message); setCalling(null); }
  };
  const list = useMemo(() => (filter ? coach.attention.filter((a) => a.alerts.some((x) => x.code === filter)) : coach.attention), [coach, filter]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const shown = list.slice((page - 1) * PAGE, page * PAGE);
  const pick = (code: HomeCoachCode | null) => { setFilter(code); setPage(1); };
  const chip = (active: boolean) => `h-8 shrink-0 rounded-full px-3 text-[12px] font-medium transition-colors ${active
    ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`;

  return (
    <Panel className={className} testId="home-attention">
      <PanelHead icon={<UsersIcon size={16} />} title={copy.attentionTitle} hint={fillTemplate(copy.attentionOf, { total: coach.activeMembers })} />
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label={copy.attentionTitle}>
        <button type="button" className={chip(filter === null)} aria-pressed={filter === null} onClick={() => pick(null)}>
          {copy.attentionAll} <span className="tabular-nums opacity-70">{coach.attentionTotal}</span>
        </button>
        {HOME_COACH_CODES.filter((c) => (coach.counts[c] ?? 0) > 0).map((c) => (
          <button key={c} type="button" className={chip(filter === c)} aria-pressed={filter === c} onClick={() => pick(c)} data-testid={`home-chip-${c}`}>
            {copy.chip[c]} <span className="tabular-nums opacity-70">{(coach.counts[c] ?? 0)}</span>
          </button>
        ))}
      </div>
      {failure && <p role="alert" className="text-[13px] text-[var(--shapeiro-accent)]">{failure}</p>}
      {shown.length === 0 ? <Empty text={copy.attentionEmpty} /> : (
        <ul>{shown.map((a) => {
          const codes = a.alerts.map((x) => x.code);
          // Filtrando os sumidos, ou quando sumir é o único aviso, o que resolve é a conversa
          const chat = canChat && codes.some((c) => AWAY.includes(c)) && (AWAY.includes(filter as HomeCoachCode) || codes.every((c) => AWAY.includes(c)));
          const action = canAssess && codes.some((c) => ASSESS.includes(c))
            ? { href: `/admin/avaliacoes/nova?aluno=${a.member.id}`, label: copy.actAssess }
            : codes.some((c) => TRAIN.includes(c)) ? { href: `/admin/alunos/${a.member.id}?aba=treino`, label: copy.actWorkout }
              : { href: `/admin/alunos/${a.member.id}`, label: copy.actProfile };
          return (
            <MemberLine key={a.member.id} member={a.member} href={`/admin/alunos/${a.member.id}`} testId="home-attention-item"
              meta={(
                <span className="flex flex-wrap gap-1 pt-1">
                  {a.alerts.slice(0, compact ? 2 : 4).map((x) => (
                    <span key={x.code} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[x.tone]}`}>{alertText(x.code, x.days)}</span>
                  ))}
                </span>
              )}
              right={chat
                ? <button type="button" className={actionClass} disabled={calling !== null} onClick={() => void call(a.member.id)} data-testid="home-attention-call">{copy.actCall}</button>
                : <Link href={action.href} className={actionClass}>{action.label}</Link>} />
          );
        })}</ul>
      )}
      <Pager page={page} total={pages} onPage={setPage} />
    </Panel>
  );
}

/** Início do professor: quem precisa de atenção (pelas regras de acompanhamento) e o ritmo da semana. */
export function CoachHome({ coach, checkIns }: { coach: HomeCoach; checkIns: HomeCheckIns | null }) {
  const { user } = useSession();
  const sessions = coach.sessionsWeek.reduce((t, d) => t + d.count, 0);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12" data-testid="home-coach">
      <Panel tint="dark" className="justify-between lg:col-span-6" testId="home-coach-hero" art="kettlebell">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[14px] font-semibold">{copy.attentionTitle}</p>
            <p className={`${bigNumber} mt-2 text-[64px]`} data-testid="home-attention-total">{coach.attentionTotal}</p>
            <p className={`mt-1 text-[13px] ${TINT_INK.dark}`}>{fillTemplate(copy.attentionOf, { total: coach.activeMembers })}</p>
          </div>
          {hasPermission(user, PERMISSIONS.ASSESSMENTS_WRITE) && (
            <Link href="/admin/avaliacoes/nova" className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--shapeiro-brand-primary)] px-5 text-[14px] font-medium text-[var(--shapeiro-on-brand)] hover:opacity-90" data-testid="home-new-assessment">
              <ActivityIcon size={16} /> {copy.newAssessment}
            </Link>
          )}
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {HOME_COACH_CODES.map((c) => (
            <li key={c} className="rounded-[16px] px-3 py-2" style={{ background: 'color-mix(in srgb, var(--shapeiro-card) 80%, transparent)' }}>
              <span className="block text-[20px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{(coach.counts[c] ?? 0)}</span>
              <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.chip[c]}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-6 lg:grid-cols-2">
        {checkIns && (
          <StatTile tint="brand" art="treadmill" label={copy.checkInsToday} value={checkIns.today}
            hint={<ChangePill value={percentChange(checkIns.today, checkIns.sameTimeLastWeek)} label={copy.vsLastWeek} />} />
        )}
        <StatTile tint="sand" art="stopwatch" label={copy.assessmentsMonth} value={coach.assessmentsThisMonth} testId="home-assessments-month"
          hint={<ChangePill value={percentChange(coach.assessmentsThisMonth, coach.assessmentsPrevMonth)} label={copy.vsPrevMonthShort} />} />
        <Panel className="gap-2 sm:col-span-1 lg:col-span-2">
          <div className="flex items-baseline justify-between">
            <span className="text-[14px] font-semibold">{copy.sessionsWeek}</span>
            <span className={`${bigNumber} text-[32px]`}>{sessions}</span>
          </div>
          <PillBars ariaLabel={copy.sessionsWeek} height={56} values={coach.sessionsWeek.map((d) => d.count)}
            labels={coach.sessionsWeek.map((d) => weekdayShort(d.date))} highlight={6} format={(v) => fillTemplate(copy.sessions, { count: v })} />
        </Panel>
      </div>

      <AttentionList coach={coach} className="lg:col-span-8" />

      <div className="flex flex-col gap-4 lg:col-span-4">
        <Panel testId="home-reassess-soon">
          <PanelHead icon={<ActivityIcon size={16} />} title={copy.reassessSoon} />
          {coach.reassessSoon.length === 0 ? <Empty text={copy.reassessSoonEmpty} /> : (
            <ul>{coach.reassessSoon.map((r) => (
              <MemberLine key={r.member.id} member={r.member} href={`/admin/alunos/${r.member.id}?aba=corpo`} meta={fillTemplate(copy.dueOn, { date: brDate(r.dueOn) })} />
            ))}</ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
