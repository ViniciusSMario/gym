'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { WorkoutPlan, WorkoutSession } from '@shapeiro/contracts';
import { Button, ChevronRightIcon, ConfirmDialog, DumbbellIcon, PlusIcon, TrashIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { workoutsApi } from '../../lib/api-workouts';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, isoToBrDate } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { Empty, Panel, PanelHead } from '../home/home-parts';
import { useSession } from '../session-provider';
import { ExerciseThumb, LogSessionDrawer, TemplatePickerDrawer } from './workout-drawers';
import { restText } from './workout-sheet';
import { GOAL_LOOK, validityText } from './workouts-view';

const copy = ptBR.ops.workouts;
const kg = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const DAY_CHIP = [
  'bg-[var(--shapeiro-tint-dark)] text-[var(--shapeiro-tint-dark-ink)]',
  'bg-[var(--shapeiro-tint-brand)] text-[var(--shapeiro-tint-brand-ink)]',
  'bg-[var(--shapeiro-tint-sand)] text-[var(--shapeiro-tint-sand-ink)]',
  'bg-[var(--shapeiro-accent)] text-white',
] as const;

/**
 * Aba Treino da ficha: a ficha ativa dia a dia (o que o aluno faz hoje), as ações do professor
 * e os treinos registrados. `needsWorkout` = o plano tem musculação (senão a ficha é opcional).
 */
export function MemberWorkoutCard({ memberId, memberName, needsWorkout, onNotice }: {
  memberId: string; memberName: string; needsWorkout: boolean; onNotice: (message: string) => void;
}) {
  const router = useRouter();
  const { user } = useSession();
  const canRead = hasPermission(user, PERMISSIONS.WORKOUTS_READ);
  const canWrite = hasPermission(user, PERMISSIONS.WORKOUTS_WRITE) && (user?.trainingAreas.workouts ?? false);
  const [dialog, setDialog] = useState<null | 'templates' | 'log' | WorkoutSession>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const planLoader = useCallback(async (signal?: AbortSignal) => {
    const list = await workoutsApi.list({ scope: 'members', memberId, status: 'ACTIVE', pageSize: 1 }, signal);
    return list.items[0] ? workoutsApi.get(list.items[0].id, signal) : null;
  }, [memberId]);
  const active = useApiResource(planLoader, [memberId], canRead);
  const sessionsLoader = useCallback((signal?: AbortSignal) => workoutsApi.sessions(memberId, 10, signal), [memberId]);
  const sessions = useApiResource(sessionsLoader, [memberId], canRead);
  if (!canRead) return null;

  const plan = active.data;
  const validity = plan ? validityText(plan) : null;
  const look = plan ? GOAL_LOOK[plan.goal] : null;

  return (
    <>
      <Panel testId="member-workout-card" art={look?.machine}>
        <PanelHead icon={<DumbbellIcon size={16} />}
          title={plan ? plan.name : copy.member.title}
          hint={plan
            ? [copy.goal[plan.goal], copy.level[plan.level], plan.startsOn ? fillTemplate(copy.member.since, { date: brDate(plan.startsOn) }) : null, validity].filter(Boolean).join(' · ')
            : needsWorkout ? copy.member.none : copy.member.optional}
          action={plan ? (
            <Link href={`/admin/treinos/${plan.id}`} data-testid="member-active-plan"
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-3 py-1.5 text-[12px] font-medium text-[var(--shapeiro-ink)] hover:bg-[var(--shapeiro-hover)]">
              {copy.member.openSheet} <ChevronRightIcon size={13} />
            </Link>
          ) : undefined} />

        {active.loading && !plan ? null : plan ? <DaysPreview plan={plan} /> : (
          <Empty text={needsWorkout ? copy.member.emptyHint : copy.member.optionalHint} />
        )}

        {canWrite && (
          <div className="flex flex-wrap gap-2">
            {plan && <Button variant="primary" size="sm" onClick={() => setDialog('log')} data-testid="member-log-session">{copy.actions.logSession}</Button>}
            <Button variant={plan ? 'ghost' : 'primary'} size="sm" leftIcon={<PlusIcon size={14} />} onClick={() => router.push(`/admin/treinos/novo?aluno=${memberId}`)}>
              {plan ? copy.member.buildNew : copy.member.build}
            </Button>
            <Button variant={plan ? 'ghost' : 'secondary'} size="sm" onClick={() => setDialog('templates')} data-testid="member-use-template">{copy.member.fromTemplate}</Button>
          </div>
        )}
      </Panel>

      {(plan || (sessions.data?.items.length ?? 0) > 0) && <Panel testId="member-sessions-card">
        <PanelHead title={copy.member.historyTitle} />
        {error && <p role="alert" className="text-[12px] text-[var(--shapeiro-accent)]">{error}</p>}
        {sessions.data && sessions.data.items.length === 0 && <Empty text={copy.member.noHistory} />}
        <ul className="flex flex-col" data-testid="member-sessions">
          {sessions.data?.items.map((s) => {
            const exercises = [...new Set(s.sets.map((set) => set.exerciseName))];
            return (
              <li key={s.id} className="flex items-start gap-3 border-b border-[var(--shapeiro-border)] py-2.5 text-[13px] last:border-0" data-testid="member-session">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-tint-brand)] font-display text-[14px] font-semibold text-[var(--shapeiro-tint-brand-ink)]">{s.dayLabel}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-[var(--shapeiro-ink)]">
                    {isoToBrDate(s.performedAt)} · {fillTemplate(copy.editor.dayTab, { label: s.dayLabel })}{s.dayName ? ` — ${s.dayName}` : ''}
                  </p>
                  <p className="mt-0.5 text-[12px] text-[var(--shapeiro-ink-muted)]">
                    {fillTemplate(copy.member.volume, { kg: kg(s.volumeKg) })}
                    {s.perceivedEffort !== null && ` · ${fillTemplate(copy.member.effort, { n: s.perceivedEffort })}`}
                    {s.recordedByName && ` · ${fillTemplate(copy.member.by, { name: s.recordedByName })}`}
                  </p>
                  <p className="mt-0.5 truncate text-[12px] text-[var(--shapeiro-ink-muted)]">{exercises.join(', ')}</p>
                </div>
                {canWrite && (
                  <Button variant="ghost" size="sm" aria-label={copy.member.removeSession} onClick={() => setDialog(s)}>
                    <TrashIcon size={14} />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Panel>}

      <TemplatePickerDrawer open={dialog === 'templates'} memberId={memberId} memberName={memberName} onClose={() => setDialog(null)}
        onDone={(created) => { setDialog(null); router.push(`/admin/treinos/${created.id}`); }} />
      <LogSessionDrawer open={dialog === 'log'} plan={plan ?? null} onClose={() => setDialog(null)}
        onSaved={() => { setDialog(null); onNotice(copy.session.saved); void sessions.reload(); }} />
      <ConfirmDialog
        open={typeof dialog === 'object' && dialog !== null}
        tone="danger"
        title={typeof dialog === 'object' && dialog ? fillTemplate(copy.member.removeSessionTitle, { date: isoToBrDate(dialog.performedAt) }) : ''}
        description={copy.member.removeSessionDescription}
        confirmLabel={copy.member.removeSession}
        loading={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          if (typeof dialog !== 'object' || !dialog) return;
          setBusy(true); setError(null);
          workoutsApi.removeSession(dialog.id)
            .then(() => { onNotice(copy.member.sessionRemoved); void sessions.reload(); })
            .catch((err: unknown) => setError(apiErrorFeedback(err).message))
            .finally(() => { setBusy(false); setDialog(null); });
        }}
      />
    </>
  );
}

/** A ficha dia a dia: escolhe o treino (A, B, C…) e vê os exercícios com séries, repetições, carga e descanso. */
function DaysPreview({ plan }: { plan: WorkoutPlan }) {
  const [dayId, setDayId] = useState(plan.days[0]?.id ?? '');
  const day = plan.days.find((d) => d.id === dayId) ?? plan.days[0];
  if (!day) return null;
  return (
    <div className="flex flex-col gap-3" data-testid="member-plan-days">
      <div role="tablist" aria-label={copy.member.daysLabel} className="flex flex-wrap gap-1.5">
        {plan.days.map((d, i) => {
          const on = d.id === day.id;
          return (
            <button key={d.id} type="button" role="tab" aria-selected={on} onClick={() => setDayId(d.id)} data-testid={`member-plan-day-${d.label}`}
              className={`inline-flex h-9 items-center gap-2 rounded-full pl-1 pr-3.5 text-[13px] font-medium transition-colors ${on
                ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
              <span className={`grid h-7 w-7 place-items-center rounded-full font-display text-[13px] font-semibold ${on
                ? 'bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)]' : DAY_CHIP[i % DAY_CHIP.length]}`}>{d.label}</span>
              {d.name || fillTemplate(copy.member.dayItems, { count: d.items.length })}
            </button>
          );
        })}
      </div>
      {day.items.length === 0 ? <Empty text={copy.member.dayEmpty} /> : (
        <ol className="grid grid-cols-1 gap-2 xl:grid-cols-2">
          {day.items.map((item, i) => (
            <li key={item.id} className="flex items-center gap-3 rounded-[16px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-2.5 pr-3.5">
              <span className="w-5 shrink-0 text-center text-[12px] font-semibold tabular-nums text-[var(--shapeiro-ink-muted)]">{i + 1}</span>
              <ExerciseThumb exercise={item.exercise} size={44} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium text-[var(--shapeiro-ink)]">{item.exercise.name}</p>
                <p className="truncate text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">
                  {[item.method !== 'NORMAL' ? copy.method[item.method] : null, restText(item.restSeconds) ? fillTemplate(copy.member.rest, { value: restText(item.restSeconds)! }) : null, item.notes]
                    .filter(Boolean).join(' · ') || ' '}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-display text-[16px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{item.sets} × {item.reps}</p>
                <p className="text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">{item.loadKg !== null ? `${kg(item.loadKg)} kg` : copy.member.noLoad}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
