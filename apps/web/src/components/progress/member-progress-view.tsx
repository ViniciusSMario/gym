'use client';

import { useEffect, useState } from 'react';
import { PERMISSIONS, WORKOUT_GOALS } from '@shapeiro/contracts';
import type { Goal, MemberProgress, WorkoutGoal } from '@shapeiro/contracts';
import { BarbellBar, Button, CalendarIcon, ChartIcon, ConfirmDialog, PlusIcon, Select, StatTile, TrophyIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { progressApi } from '../../lib/api-progress';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, isoToBrDate } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { FormAlert } from '../admin/form-alert';
import { EvolutionChart } from '../assessment/evolution-chart';
import { Empty, Panel, PanelHead } from '../home/home-parts';
import { useSession } from '../session-provider';
import { FrequencyChart } from './frequency-chart';
import { fmtValue, GoalDrawer } from './goal-drawer';

const copy = ptBR.ops.progress;
const g = copy.goals;
const textareaClass = 'w-full rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-2.5 text-[14px] text-[var(--shapeiro-ink)] placeholder:text-[var(--shapeiro-ink-muted)] hover:border-[var(--shapeiro-border-strong)] focus:border-[var(--shapeiro-ink)] focus:bg-[var(--shapeiro-card)] focus:outline-none';
const num = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

/** Título da meta: o digitado ou um montado pelo tipo ("Peso: 85 kg", "Cintura: 80 cm"). */
export function goalTitle(goal: Goal): string {
  if (goal.type === 'CUSTOM' || goal.targetValue === null) return goal.title ?? g.type.CUSTOM;
  const auto = fillTemplate(g.auto[goal.type], {
    value: fmtValue(goal.targetValue, goal.unit),
    site: goal.site ? ptBR.ops.assessments.site[goal.site] : '',
    exercise: goal.exerciseName ?? '',
  });
  return goal.title ?? auto;
}

export function deadlineText(goal: Goal): string {
  if (goal.status === 'ACHIEVED') return fillTemplate(g.achievedOn, { date: isoToBrDate(goal.achievedAt) });
  if (goal.status === 'CANCELED') return g.canceled;
  if (goal.daysLeft === null) return g.noDeadline;
  if (goal.daysLeft === 0) return g.today;
  return goal.daysLeft > 0 ? fillTemplate(g.daysLeft, { count: goal.daysLeft }) : fillTemplate(g.late, { count: -goal.daysLeft });
}

/** Formulário do objetivo do aluno (objetivo, treinos por semana, combinado). Vai dentro da gaveta da ficha. */
export function ObjectiveForm({ memberId, data, onSaved, onCancel }: {
  memberId: string; data: MemberProgress['profile']; onSaved: (message: string) => void; onCancel: () => void;
}) {
  const p = copy.profile;
  const [goal, setGoal] = useState<WorkoutGoal | ''>(data.goal ?? '');
  const [weekly, setWeekly] = useState(data.weeklyTarget ? String(data.weeklyTarget) : '');
  const [notes, setNotes] = useState(data.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function save() {
    setBusy(true); setMessage(null);
    try {
      await progressApi.saveProfile(memberId, { goal: goal || null, weeklyTarget: weekly ? Number(weekly) : null, notes: notes || null });
      onSaved(p.saved);
    } catch (error) {
      setMessage(apiErrorFeedback(error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4" data-testid="progress-profile">
      <p className="text-[13px] leading-relaxed text-[var(--shapeiro-ink-muted)]">{p.hint}</p>
      {message && <FormAlert message={message} />}
      <Select label={p.goal} value={goal} onChange={(e) => setGoal(e.target.value as WorkoutGoal | '')} data-testid="profile-goal">
        <option value="">{p.noGoal}</option>
        {WORKOUT_GOALS.map((value) => <option key={value} value={value}>{ptBR.ops.workouts.goal[value]}</option>)}
      </Select>
      <Select label={p.weekly} value={weekly} onChange={(e) => setWeekly(e.target.value)} data-testid="profile-weekly">
        <option value="">{p.weeklyNone}</option>
        {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{fillTemplate(p.weeklyOption, { count: n })}</option>)}
      </Select>
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium text-[var(--shapeiro-ink)]">{p.notes}</span>
        <textarea rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={p.notesPlaceholder}
          className={textareaClass} data-testid="profile-notes" />
      </label>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel} disabled={busy}>{ptBR.common.cancel}</Button>
        <Button variant="primary" size="sm" loading={busy} onClick={() => void save()} data-testid="profile-save">{p.save}</Button>
      </div>
    </div>
  );
}

function GoalRow({ goal, canWrite, onChange, onRemove }: {
  goal: Goal; canWrite: boolean; onChange: (status: Goal['status']) => void; onRemove: () => void;
}) {
  const active = goal.status === 'ACTIVE';
  const late = active && goal.daysLeft !== null && goal.daysLeft < 0;
  const auto = goalTitle({ ...goal, title: null });
  return (
    <li className="flex flex-col gap-2.5 py-3.5" data-testid={`goal-${goal.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={`text-[14px] font-medium ${active ? 'text-[var(--shapeiro-ink)]' : 'text-[var(--shapeiro-ink-muted)] line-through decoration-1'}`}>{goalTitle(goal)}</p>
          <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">
            {g.type[goal.type]}{goal.title && goal.type !== 'CUSTOM' ? ` · ${auto}` : ''}
            {' · '}<span className={late ? 'font-medium text-[var(--shapeiro-danger)]' : ''}>{deadlineText(goal)}</span>
          </p>
        </div>
        {canWrite && (
          <div className="flex flex-wrap gap-1">
            {active ? (
              <>
                <Button size="sm" variant={goal.reached ? 'primary' : 'secondary'} onClick={() => onChange('ACHIEVED')} data-testid="goal-complete">{g.complete}</Button>
                <Button size="sm" variant="ghost" onClick={() => onChange('CANCELED')}>{g.cancel}</Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => onChange('ACTIVE')}>{g.reopen}</Button>
            )}
            <Button size="sm" variant="ghost" onClick={onRemove} aria-label={`${g.remove}: ${goalTitle(goal)}`}>{g.remove}</Button>
          </div>
        )}
      </div>
      {goal.type !== 'CUSTOM' && active && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">
            <span>{g.start}: {goal.startValue === null ? g.noData : fmtValue(goal.startValue, goal.unit)}</span>
            <span className="font-medium text-[var(--shapeiro-ink)]" data-testid="goal-current">{g.now}: {goal.currentValue === null ? g.noData : fmtValue(goal.currentValue, goal.unit)}</span>
            <span>{g.target}: {fmtValue(goal.targetValue!, goal.unit)}</span>
          </div>
          {goal.progressPercent !== null && (
            <div className="flex items-center gap-2">
              <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={goal.progressPercent}
                aria-label={fillTemplate(g.progressLabel, { percent: goal.progressPercent })}
                className="flex min-w-0 flex-1">
                <BarbellBar percent={goal.progressPercent} size="sm" />
              </div>
              <span className="w-24 text-right text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]" data-testid="goal-progress">
                {fillTemplate(g.progressLabel, { percent: goal.progressPercent })}
              </span>
            </div>
          )}
          {goal.reached && <p className="text-[12px] font-medium text-[var(--shapeiro-positive)]">{g.reached}</p>}
        </div>
      )}
      {goal.notes && <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{goal.notes}</p>}
    </li>
  );
}

/** Metas do aluno: em andamento, encerradas (recolhidas), criar, concluir, cancelar e apagar. */
export function GoalsPanel({ memberId, data, onChanged }: { memberId: string; data: MemberProgress; onChanged: (message?: string) => void }) {
  const { user } = useSession();
  const canWrite = hasPermission(user, PERMISSIONS.WORKOUTS_WRITE);
  const [drawer, setDrawer] = useState(false);
  const [removing, setRemoving] = useState<Goal | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = data.goals.filter((goal) => goal.status === 'ACTIVE');
  const closed = data.goals.filter((goal) => goal.status !== 'ACTIVE');

  async function changeStatus(goal: Goal, status: Goal['status']) {
    setError(null);
    try { await progressApi.updateGoal(goal.id, { status }); onChanged(); } catch (err) { setError(apiErrorFeedback(err).message); }
  }

  return (
    <Panel testId="progress-goals" className="gap-2">
      <PanelHead icon={<TrophyIcon size={16} />} title={g.title} hint={g.hint}
        action={canWrite ? <Button variant="primary" size="sm" leftIcon={<PlusIcon size={14} />} onClick={() => setDrawer(true)} data-testid="goal-add">{g.add}</Button> : undefined} />
      {error && <FormAlert message={error} />}
      {data.goals.length === 0 && <Empty text={g.empty} />}
      {active.length > 0 && (
        <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]" aria-label={g.active} data-testid="goals-active">
          {active.map((goal) => <GoalRow key={goal.id} goal={goal} canWrite={canWrite} onChange={(s) => void changeStatus(goal, s)} onRemove={() => setRemoving(goal)} />)}
        </ul>
      )}
      {closed.length > 0 && (
        <details className="text-[13px]">
          <summary className="cursor-pointer select-none font-medium text-[var(--shapeiro-ink-muted)]">{g.closed} ({closed.length})</summary>
          <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]" data-testid="goals-closed">
            {closed.map((goal) => <GoalRow key={goal.id} goal={goal} canWrite={canWrite} onChange={(s) => void changeStatus(goal, s)} onRemove={() => setRemoving(goal)} />)}
          </ul>
        </details>
      )}
      <GoalDrawer open={drawer} memberId={memberId} records={data.records} onClose={() => setDrawer(false)}
        onCreated={() => { setDrawer(false); onChanged(g.form.created); }} />
      <ConfirmDialog open={removing !== null} tone="danger" title={g.removeTitle} description={g.removeText} confirmLabel={g.remove}
        loading={busy} onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          setBusy(true);
          progressApi.removeGoal(removing.id)
            .then(() => { setRemoving(null); onChanged(); })
            .catch((err: unknown) => { setRemoving(null); setError(apiErrorFeedback(err).message); })
            .finally(() => setBusy(false));
        }} />
    </Panel>
  );
}

/** Frequência: números de 30 dias, média, semanas na meta e o gráfico das últimas 12 semanas. */
export function FrequencyPanel({ data }: { data: MemberProgress }) {
  const f = data.frequency;
  const fc = copy.frequency;
  return (
    <Panel testId="progress-frequency">
      <PanelHead icon={<CalendarIcon size={16} />} title={fc.title} hint={fc.hint} />
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatTile tint="dark" art="dumbbell" label={fc.last30Sessions} value={String(f.sessionsLast30)} testId="stat-sessions" />
        <StatTile tint="brand" art="treadmill" label={fc.last30CheckIns} value={String(f.checkInsLast30)} testId="stat-checkins" />
        <StatTile tint="sand" art="stopwatch" label={fc.average} value={num(f.averagePerWeek)} hint={fc.averageHint} testId="stat-average" />
        <StatTile tint="plain" art="kettlebell" label={fc.streak} value={f.weeksOnTarget === null ? '—' : String(f.weeksOnTarget)}
          hint={f.weeksOnTarget === null ? fc.streakNone : fillTemplate(fc.streakOf, { count: data.profile.weeklyTarget ?? 0 })} testId="stat-streak" />
      </div>
      {f.weeks.some((w) => w.sessions || w.checkIns)
        ? <FrequencyChart weeks={f.weeks} target={data.profile.weeklyTarget} />
        : <Empty text={fc.empty} />}
      <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">
        {fillTemplate(fc.lastSession, { date: f.lastSessionAt ? isoToBrDate(f.lastSessionAt, data.timezone) : fc.never })}
        {' · '}{fillTemplate(fc.lastCheckIn, { date: f.lastCheckInAt ? isoToBrDate(f.lastCheckInAt, data.timezone) : fc.never })}
      </p>
    </Panel>
  );
}

/** Recordes pessoais (melhor carga, 1RM estimado, mais repetições) tirados dos treinos registrados. */
export function RecordsPanel({ data }: { data: MemberProgress }) {
  return (
    <Panel testId="progress-records">
      <PanelHead icon={<TrophyIcon size={16} />} title={copy.records.title} hint={data.records.length ? copy.records.hint : undefined} />
      {data.records.length === 0 ? <Empty text={copy.records.empty} /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] tabular-nums">
            <thead>
              <tr className="text-left text-[12px] text-[var(--shapeiro-ink-muted)]">
                <th className="py-1.5 pr-3 font-medium">{copy.records.exercise}</th>
                <th className="pr-3 font-medium">{copy.records.bestLoad}</th>
                <th className="pr-3 font-medium">{copy.records.best1Rm}</th>
                <th className="pr-3 font-medium">{copy.records.maxReps}</th>
              </tr>
            </thead>
            <tbody>
              {data.records.map((r) => (
                <tr key={r.exerciseId} className="border-t border-[var(--shapeiro-border)] text-[var(--shapeiro-ink)]" data-testid={`record-${r.exerciseId}`}>
                  <td className="py-2 pr-3 font-medium">{r.exerciseName}</td>
                  <td className="pr-3">{r.bestLoadKg === null ? '—' : (
                    <span title={brDate(r.bestLoadOn)}>{fillTemplate(copy.records.loadReps, { load: num(r.bestLoadKg), reps: r.bestLoadReps ?? 0 })}</span>
                  )}</td>
                  <td className="pr-3">{r.best1RmKg === null ? '—' : <span title={brDate(r.best1RmOn)}>{num(r.best1RmKg)} kg</span>}</td>
                  <td className="pr-3">{r.maxReps}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/** Evolução de carga de um exercício (maior carga e 1RM estimado por dia de treino). */
export function LoadsPanel({ data }: { data: MemberProgress }) {
  const loads = data.loads;
  const [exerciseId, setExerciseId] = useState(loads[0]?.exerciseId ?? '');
  useEffect(() => {
    if (!loads.some((l) => l.exerciseId === exerciseId)) setExerciseId(loads[0]?.exerciseId ?? '');
  }, [loads, exerciseId]);
  const series = loads.find((l) => l.exerciseId === exerciseId) ?? null;
  return (
    <Panel testId="progress-loads">
      <PanelHead icon={<ChartIcon size={16} />} title={copy.loads.title} />
      {loads.length === 0 ? <Empty text={copy.loads.empty} /> : (
        <>
          <Select label={copy.loads.exercise} value={exerciseId} onChange={(e) => setExerciseId(e.target.value)} data-testid="loads-exercise">
            {loads.map((l) => <option key={l.exerciseId} value={l.exerciseId}>{l.exerciseName}</option>)}
          </Select>
          {series && series.points.length > 1 ? (
            <EvolutionChart title={series.exerciseName} unit="kg" dates={series.points.map((p) => p.date)} series={[
              { key: 'load', label: copy.loads.maxLoad, short: copy.loads.maxShort, color: 'var(--shapeiro-series-1)', values: series.points.map((p) => p.maxLoadKg) },
              { key: 'rm', label: copy.loads.est1Rm, short: '1RM', color: 'var(--shapeiro-series-2)', values: series.points.map((p) => p.est1RmKg) },
            ]} />
          ) : <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.loads.single}</p>}
        </>
      )}
    </Panel>
  );
}
