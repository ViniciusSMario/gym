'use client';

import Link from 'next/link';
import { evolutionTone } from '@shapeiro/contracts';
import type { Assessment, BodySite, FollowUpAlert, FollowUpCode, MemberDetail, WorkoutGoal } from '@shapeiro/contracts';
import { ActivityIcon, AlertCircleIcon, CheckIcon, ChevronRightIcon, DumbbellIcon, TicketIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { addDaysTo, brDate, daysBetweenInclusive, formatCents, isoToBrDate, todayIn } from '../../lib/ops-format';
import { FrequencyChart } from '../progress/frequency-chart';
import { Empty, Panel, PanelHead, bigNumber } from '../home/home-parts';
import { COMPOSITION, Delta, Sparkline, deltaUnit, firstLast, num, withUnit } from './parts';
import type { MemberProfileData } from './use-member-profile';

const copy = ptBR.ops.memberProfile;
const ov = copy.overview;
const ac = ptBR.ops.assessments;

export type ProfileTab = 'resumo' | 'corpo' | 'treino' | 'financeiro' | 'cadastro';
export type AlertAction = { label: string; href?: string; onClick?: () => void; external?: boolean };

const TONE_DOT = {
  critical: 'bg-[var(--shapeiro-accent-bg)] text-[var(--shapeiro-accent)]',
  warning: 'bg-[var(--shapeiro-warning-bg)] text-[var(--shapeiro-warning)]',
  info: 'bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink-soft)]',
} as const;
const COMP_TINT = {
  weight: 'bg-[var(--shapeiro-tint-dark)] text-[var(--shapeiro-tint-dark-ink)]', bodyFat: 'bg-[var(--shapeiro-tint-brand)]',
  leanMass: 'bg-[var(--shapeiro-tint-sand)]', fatMass: 'bg-[var(--shapeiro-card)] border border-[var(--shapeiro-border)]',
} as const;
const COMP_INK = {
  weight: 'text-[var(--shapeiro-tint-dark-muted)]', bodyFat: 'text-[var(--shapeiro-tint-brand-ink)]',
  leanMass: 'text-[var(--shapeiro-tint-sand-ink)]', fatMass: 'text-[var(--shapeiro-ink-muted)]',
} as const;

export function alertText(alert: FollowUpAlert): string {
  if (alert.code === 'OVERDUE') return fillTemplate(copy.alerts.OVERDUE, { count: alert.count ?? 0, amount: formatCents(alert.amountCents ?? 0) });
  if (alert.code === 'REASSESSMENT_DUE' && (alert.days ?? 0) > 0) return fillTemplate(copy.alerts.REASSESSMENT_LATE, { days: alert.days ?? 0 });
  return fillTemplate(copy.alerts[alert.code], { days: alert.days ?? 0, count: alert.count ?? 0 });
}

/** Visão geral da ficha: o que fazer agora, se entra hoje, o corpo, o treino e a frequência. */
export function OverviewTab({ detail, data, goal, actionFor, onTab }: {
  detail: MemberDetail; data: MemberProfileData; goal: WorkoutGoal | null;
  actionFor: (code: FollowUpCode) => AlertAction | null; onTab: (tab: ProfileTab) => void;
}) {
  const half = data.canBody && data.canTrain;
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <NextSteps alerts={data.alerts} actionFor={actionFor} className="xl:col-span-7" />
      <AccessPanel detail={detail} data={data} onTab={onTab} className="xl:col-span-5" />
      {data.canBody && <BodySummary detail={detail} data={data} goal={goal} onTab={onTab} className={half ? 'xl:col-span-7' : 'xl:col-span-12'} />}
      {data.canTrain && <TrainingSummary data={data} onTab={onTab} className={half ? 'xl:col-span-5' : 'xl:col-span-12'} />}
      {data.canTrain && data.progress.data && (
        <Panel className="xl:col-span-12" testId="profile-frequency">
          <PanelHead title={copy.frequency.title}
            action={<SeeTab label={ov.seeTraining} onClick={() => onTab('treino')} />} />
          {data.progress.data.frequency.weeks.some((w) => w.sessions || w.checkIns)
            ? <FrequencyChart weeks={data.progress.data.frequency.weeks} target={data.progress.data.profile.weeklyTarget} />
            : <Empty text={ptBR.ops.progress.frequency.empty} />}
        </Panel>
      )}
    </div>
  );
}

function SeeTab({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="inline-flex w-fit shrink-0 items-center gap-1 rounded-full bg-[var(--shapeiro-field)] px-3 py-1.5 text-[12px] font-medium text-[var(--shapeiro-ink-soft)] hover:text-[var(--shapeiro-ink)]">
      {label} <ChevronRightIcon size={13} />
    </button>
  );
}

function NextSteps({ alerts, actionFor, className }: { alerts: FollowUpAlert[] | null; actionFor: (code: FollowUpCode) => AlertAction | null; className: string }) {
  if (alerts === null) return <Panel className={`${className} min-h-[180px] animate-pulse`}><span className="sr-only">{ptBR.common.loading}</span></Panel>;
  if (alerts.length === 0) {
    return (
      <Panel tint="sand" art="wallBall" className={className} testId="member-alerts">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--shapeiro-card)] text-[var(--shapeiro-positive)]"><CheckIcon size={18} /></span>
        <div>
          <h2 className="font-display text-[21px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{ov.allGoodTitle}</h2>
          <p className="mt-1 text-[13px] text-[var(--shapeiro-tint-sand-ink)]">{copy.allGood}</p>
        </div>
      </Panel>
    );
  }
  return (
    <Panel className={className} testId="member-alerts">
      <PanelHead icon={<AlertCircleIcon size={16} />} title={copy.alertsTitle} hint={fillTemplate(ov.alertsCount, { count: alerts.length })} />
      <ul className="flex flex-col gap-2">
        {alerts.map((alert) => {
          const action = actionFor(alert.code);
          const cls = 'inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--shapeiro-ink)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--shapeiro-card)] transition-opacity hover:opacity-90';
          return (
            <li key={alert.code} className="flex items-center gap-3 rounded-[16px] bg-[var(--shapeiro-field)] py-2 pl-2 pr-2" data-testid={`alert-${alert.code}`}>
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${TONE_DOT[alert.tone]}`}><AlertCircleIcon size={16} /></span>
              <span className="min-w-0 flex-1 text-[13.5px] font-medium text-[var(--shapeiro-ink)]">{alertText(alert)}</span>
              {action && (action.href
                ? <a href={action.href} className={cls} {...(action.external ? { target: '_blank', rel: 'noreferrer' } : {})} data-testid={`alert-action-${alert.code}`}>{action.label}</a>
                : <button type="button" onClick={action.onClick} className={cls} data-testid={`alert-action-${alert.code}`}>{action.label}</button>)}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function AccessPanel({ detail, data, onTab, className }: { detail: MemberDetail; data: MemberProfileData; onTab: (tab: ProfileTab) => void; className: string }) {
  const { access } = detail;
  const today = todayIn(data.tz);
  const left = access.dueDate ? daysBetweenInclusive(today, access.dueDate) - 1 : null;
  const f = data.progress.data?.frequency;
  const last = [f?.lastSessionAt, f?.lastCheckInAt].filter((v): v is string => Boolean(v)).sort().pop();
  return (
    <Panel tint={access.allowed ? 'sand' : 'rose'} art={access.allowed ? 'kettlebell' : 'stopwatch'} className={className} testId="profile-access">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--shapeiro-ink-muted)]">{ptBR.ops.memberDetail.accessTitle}</p>
          <p className={`${bigNumber} mt-2 text-[34px] font-normal`}>{access.allowed ? ptBR.ops.memberDetail.allowed : ptBR.ops.memberDetail.denied}</p>
          <p className="mt-1.5 text-[13px] text-[var(--shapeiro-ink-soft)]">{access.reason}</p>
        </div>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink-soft)]"><TicketIcon size={17} /></span>
      </div>
      <dl className="grid grid-cols-2 gap-3 border-t border-[color-mix(in_srgb,var(--shapeiro-ink)_10%,transparent)] pt-3 text-[13px]">
        <div>
          <dt className="text-[var(--shapeiro-ink-muted)]">{ptBR.ops.memberDetail.planLabel}</dt>
          <dd className="mt-0.5 font-medium text-[var(--shapeiro-ink)]">{access.planName ?? ov.noPlan}</dd>
        </div>
        <div>
          <dt className="text-[var(--shapeiro-ink-muted)]">{ptBR.ops.memberDetail.dueLabel}</dt>
          <dd className="mt-0.5 font-medium tabular-nums text-[var(--shapeiro-ink)]">
            {brDate(access.dueDate)}
            {left !== null && left >= 0 && <span className="block text-[12px] font-normal text-[var(--shapeiro-ink-muted)]">{left === 0 ? ov.dueToday : fillTemplate(ov.dueIn, { days: left })}</span>}
          </dd>
        </div>
        {data.canTrain && (
          <div className="col-span-2">
            <dt className="text-[var(--shapeiro-ink-muted)]">{ov.lastVisit}</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-[var(--shapeiro-ink)]">{last ? isoToBrDate(last, data.tz) : copy.frequency.never}</dd>
          </div>
        )}
      </dl>
      <SeeTab label={ov.seeFinance} onClick={() => onTab('financeiro')} />
    </Panel>
  );
}

function BodySummary({ detail, data, goal, onTab, className }: {
  detail: MemberDetail; data: MemberProfileData; goal: WorkoutGoal | null; onTab: (tab: ProfileTab) => void; className: string;
}) {
  const { items, chronological } = data;
  const latest = items[0] ?? null;
  if (!data.assessments.data) return <Panel className={`${className} min-h-[260px] animate-pulse`}><span className="sr-only">{ptBR.common.loading}</span></Panel>;
  if (!latest) {
    return (
      <Panel className={className} testId="profile-body">
        <PanelHead icon={<ActivityIcon size={16} />} title={copy.body.title} />
        <div className="flex flex-col items-start gap-3 rounded-[18px] bg-[var(--shapeiro-field)] p-5">
          <p className="max-w-md text-[14px] leading-relaxed text-[var(--shapeiro-ink-soft)]">{copy.body.empty}</p>
          <Link href={`/admin/avaliacoes/nova?aluno=${detail.member.id}`}
            className="inline-flex h-9 items-center rounded-full bg-[var(--shapeiro-ink)] px-4 text-[13px] font-medium text-[var(--shapeiro-card)]">{copy.body.start}</Link>
        </div>
      </Panel>
    );
  }
  const several = chronological.length > 1;
  const top = (Object.keys(latest.measurements) as BodySite[])
    .map((site) => ({ site, fl: firstLast(chronological, (a: Assessment) => a.measurements[site] ?? null) }))
    .filter((r): r is { site: BodySite; fl: NonNullable<ReturnType<typeof firstLast>> } => Boolean(r.fl && r.fl.lastIndex > r.fl.firstIndex))
    .sort((a, b) => Math.abs(b.fl.last - b.fl.first) - Math.abs(a.fl.last - a.fl.first))
    .slice(0, 4);

  return (
    <Panel className={className} testId="profile-body">
      <PanelHead icon={<ActivityIcon size={16} />} title={copy.body.title}
        hint={`${fillTemplate(copy.body.last, { date: brDate(latest.assessedOn) })} · ${fillTemplate(copy.body.next, { date: brDate(addDaysTo(latest.assessedOn, data.rules.reassessmentIntervalDays)) })}`}
        action={<SeeTab label={ov.seeBody} onClick={() => onTab('corpo')} />} />
      <div className="grid grid-cols-2 gap-2.5">
        {COMPOSITION.map((c) => {
          const fl = firstLast(chronological, c.pick);
          const change = fl ? fl.last - fl.first : 0;
          const tone = evolutionTone(c.key, change, goal);
          return (
            <div key={c.key} className={`flex min-w-0 flex-col gap-1.5 rounded-[20px] p-4 ${COMP_TINT[c.key]}`} data-testid={`transform-${c.key}`}>
              <span className={`text-[12px] font-medium ${COMP_INK[c.key]}`}>{copy.transform[c.key]}</span>
              <span className={`${bigNumber} text-[28px]`}>{fl ? withUnit(fl.last, c.unit) : '—'}</span>
              {fl && fl.lastIndex > fl.firstIndex ? (
                <div className="flex items-end justify-between gap-2">
                  <span className="flex flex-col text-[12px]">
                    <Delta value={change} unit={deltaUnit(c.unit)} tone={tone} pill />
                    <span className={`mt-1 ${COMP_INK[c.key]}`}>{fillTemplate(ov.sinceFirst, { date: brDate(chronological[fl.firstIndex]!.assessedOn) })}</span>
                  </span>
                  <span className="hidden w-full max-w-[140px] sm:block"><Sparkline values={fl.values} tone={tone} label={copy.transform[c.key]} /></span>
                </div>
              ) : <span className={`text-[12px] ${COMP_INK[c.key]}`}>{several ? ' ' : ov.firstOnly}</span>}
            </div>
          );
        })}
      </div>
      {top.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-[12px] font-medium text-[var(--shapeiro-ink-muted)]">{copy.transform.topChanges}</h3>
          <ul className="flex flex-wrap gap-1.5">
            {top.map(({ site, fl }) => (
              <li key={site} className="inline-flex items-center gap-2 rounded-full bg-[var(--shapeiro-field)] py-1 pl-3 pr-1 text-[12px] text-[var(--shapeiro-ink)]">
                {ac.site[site]} <Delta value={fl.last - fl.first} unit="cm" tone={evolutionTone(site, fl.last - fl.first, goal)} pill />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function TrainingSummary({ data, onTab, className }: { data: MemberProfileData; onTab: (tab: ProfileTab) => void; className: string }) {
  const plan = data.activeWorkout;
  const f = data.progress.data?.frequency;
  const target = data.progress.data?.profile.weeklyTarget ?? null;
  return (
    <Panel className={className} testId="profile-workout">
      <PanelHead icon={<DumbbellIcon size={16} />} title={copy.workout.title} action={<SeeTab label={ov.seeTraining} onClick={() => onTab('treino')} />} />
      {!data.workoutsOn ? null : plan ? (
        <Link href={`/admin/treinos/${plan.id}`} className="flex flex-col gap-2 rounded-[18px] bg-[var(--shapeiro-field)] p-4 hover:bg-[var(--shapeiro-hover)]">
          <span className="text-[15px] font-semibold text-[var(--shapeiro-ink)]">{plan.name}</span>
          <span className="flex flex-wrap items-center gap-1.5">
            {plan.dayLabels.map((label) => (
              <span key={label} className="grid h-7 w-7 place-items-center rounded-full bg-[var(--shapeiro-card)] font-display text-[13px] font-semibold text-[var(--shapeiro-ink)]">{label}</span>
            ))}
            <span className="ml-1 text-[12px] text-[var(--shapeiro-ink-muted)]">
              {[ptBR.ops.workouts.goal[plan.goal], plan.startsOn ? fillTemplate(copy.workout.since, { date: brDate(plan.startsOn) }) : null].filter(Boolean).join(' · ')}
            </span>
          </span>
        </Link>
      ) : (
        <p className="rounded-[18px] bg-[var(--shapeiro-field)] p-4 text-[13px] text-[var(--shapeiro-ink-soft)]">{data.needsWorkout ? copy.workout.empty : ov.noSheetNeeded}</p>
      )}
      {f && (
        <dl className="grid grid-cols-3 gap-2 text-[12px]">
          <div>
            <dt className="text-[var(--shapeiro-ink-muted)]">{ov.sessions30}</dt>
            <dd className={`${bigNumber} mt-1 text-[24px]`}>{f.sessionsLast30}</dd>
          </div>
          <div>
            <dt className="text-[var(--shapeiro-ink-muted)]">{ov.perWeek}</dt>
            <dd className={`${bigNumber} mt-1 text-[24px]`}>{num(f.averagePerWeek)}{target ? <span className="text-[14px] text-[var(--shapeiro-ink-muted)]"> / {target}</span> : null}</dd>
          </div>
          <div>
            <dt className="text-[var(--shapeiro-ink-muted)]">{ov.lastTraining}</dt>
            <dd className="mt-1.5 text-[14px] font-medium tabular-nums text-[var(--shapeiro-ink)]">{f.lastSessionAt ? isoToBrDate(f.lastSessionAt, data.tz) : copy.frequency.never}</dd>
          </div>
        </dl>
      )}
    </Panel>
  );
}
