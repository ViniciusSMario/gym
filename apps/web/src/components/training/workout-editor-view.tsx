'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PERMISSIONS, WORKOUT_GOALS, WORKOUT_LEVELS, WORKOUT_LIMITS, WORKOUT_METHODS } from '@shapeiro/contracts';
import type {
  SaveWorkoutPlanInput, WorkoutExerciseRef, WorkoutGoal, WorkoutLevel, WorkoutMethod, WorkoutPlan,
} from '@shapeiro/contracts';
import {
  ArrowDownIcon, ArrowUpIcon, BandCard, Button, ChevronLeftIcon, ConfirmDialog, InnerCard, Input, PencilIcon, PlusIcon, Select,
  StatusPill, Switch, TrashIcon,
} from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { membersApi } from '../../lib/api-ops';
import { workoutsApi } from '../../lib/api-workouts';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard } from '../admin-shell';
import { FormAlert } from '../admin/form-alert';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { useSession } from '../session-provider';
import { ExercisePickerDrawer, ExerciseThumb, LogSessionDrawer, parseKg, PrescribeDrawer } from './workout-drawers';
import { validityText } from './workouts-view';
import { WorkoutSheet } from './workout-sheet';

const copy = ptBR.ops.workouts;
const e = copy.editor;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

type ItemDraft = {
  key: string; exercise: WorkoutExerciseRef; sets: string; reps: string; load: string; rest: string;
  method: WorkoutMethod; tempo: string; notes: string;
};
type DayDraft = { key: string; label: string; name: string; items: ItemDraft[] };
type Draft = { name: string; goal: WorkoutGoal; level: WorkoutLevel; notes: string; startsOn: string; endsOn: string; shared: boolean; days: DayDraft[] };

let seq = 0;
const newKey = () => `k${++seq}`;
const kgText = (kg: number | null) => (kg === null ? '' : String(kg).replace('.', ','));

/** sharedDefault: modelo novo do dono/gestor nasce da academia; do professor, só dele (ADR-025). */
const toDraft = (plan: WorkoutPlan | null, sharedDefault = false): Draft => ({
  name: plan?.name ?? '', goal: plan?.goal ?? 'HYPERTROPHY', level: plan?.level ?? 'BEGINNER', notes: plan?.notes ?? '',
  startsOn: plan?.startsOn ?? '', endsOn: plan?.endsOn ?? '', shared: plan?.shared ?? sharedDefault,
  days: plan
    ? plan.days.map((day) => ({
      key: newKey(), label: day.label, name: day.name ?? '',
      items: day.items.map((item) => ({
        key: newKey(), exercise: item.exercise, sets: String(item.sets), reps: item.reps, load: kgText(item.loadKg),
        rest: item.restSeconds === null ? '' : String(item.restSeconds), method: item.method, tempo: item.tempo ?? '', notes: item.notes ?? '',
      })),
    }))
    : [{ key: newKey(), label: 'A', name: '', items: [] }],
});

/** Sem as chaves internas: usado para saber se há alteração não salva. */
const fingerprint = (draft: Draft) => JSON.stringify({
  ...draft,
  days: draft.days.map((day) => ({
    label: day.label, name: day.name,
    items: day.items.map((i) => [i.exercise.id, i.sets, i.reps, i.load, i.rest, i.method, i.tempo, i.notes]),
  })),
});

function toInput(draft: Draft): SaveWorkoutPlanInput | string {
  const days: SaveWorkoutPlanInput['days'] = [];
  for (const day of draft.days) {
    if (day.items.length === 0) return e.needExercise;
    const items: SaveWorkoutPlanInput['days'][number]['items'] = [];
    for (const item of day.items) {
      const sets = Number(item.sets);
      const rest = item.rest.trim() ? Number(item.rest) : null;
      const load = parseKg(item.load);
      if (!Number.isInteger(sets) || sets < 1 || sets > WORKOUT_LIMITS.sets || !item.reps.trim()
        || (rest !== null && (!Number.isInteger(rest) || rest < 0 || rest > 900))) {
        return fillTemplate(e.invalidNumber, { name: item.exercise.name });
      }
      if (load === 'invalid') return fillTemplate(e.invalidLoad, { name: item.exercise.name });
      items.push({
        exerciseId: item.exercise.id, sets, reps: item.reps.trim(), loadKg: load, restSeconds: rest, method: item.method,
        tempo: item.tempo.trim() || null, notes: item.notes.trim() || null,
      });
    }
    days.push({ label: day.label, name: day.name.trim() || null, items });
  }
  return {
    name: draft.name.trim(), goal: draft.goal, level: draft.level, notes: draft.notes.trim() || null,
    startsOn: draft.startsOn || null, endsOn: draft.endsOn || null, shared: draft.shared, days,
  };
}

export function WorkoutEditorView({ planId, memberId }: { planId: string | null; memberId?: string | null }) {
  const router = useRouter();
  const { user } = useSession();
  const gymName = user?.organization.branding.brandName || user?.organization.name || '';
  const canRead = hasPermission(user, PERMISSIONS.WORKOUTS_READ);
  const canWrite = hasPermission(user, PERMISSIONS.WORKOUTS_WRITE) && (user?.trainingAreas.workouts ?? false);

  const planLoader = useCallback((signal?: AbortSignal) => workoutsApi.get(planId!, signal), [planId]);
  const remote = useApiResource(planLoader, [planId], canRead && Boolean(planId));
  const memberLoader = useCallback((signal?: AbortSignal) => membersApi.detail(memberId!, signal), [memberId]);
  const member = useApiResource(memberLoader, [memberId], canRead && !planId && Boolean(memberId));

  const [plan, setPlan] = useState<WorkoutPlan | null>(null);
  const [draft, setDraft] = useState<Draft>(() => toDraft(null, user?.role.code !== 'INSTRUCTOR'));
  const [saved, setSaved] = useState(() => fingerprint(draft));
  const [activeDay, setActiveDay] = useState(0);
  /** Ficha salva abre como papel; "Editar ficha" abre o formulário. */
  const [mode, setMode] = useState<'sheet' | 'edit'>(planId ? 'sheet' : 'edit');
  const [picker, setPicker] = useState(false);
  const [dialog, setDialog] = useState<null | 'prescribe' | 'log' | 'delete' | { removeDay: number }>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const dirty = fingerprint(draft) !== saved;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const adopt = useCallback((next: WorkoutPlan) => {
    const d = toDraft(next);
    setPlan(next); setDraft(d); setSaved(fingerprint(d));
    setActiveDay((i) => Math.min(i, Math.max(0, d.days.length - 1)));
  }, []);
  useEffect(() => { if (remote.data) adopt(remote.data); }, [remote.data, adopt]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirtyRef.current) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const memberName = plan?.memberName ?? (member.data ? member.data.member.socialName || member.data.member.fullName : null);
  const isTemplate = plan ? plan.isTemplate : !memberId;
  // modelo de outro professor: usa (passa para aluno, faz cópia), mas não muda
  const canEdit = canWrite && (plan ? plan.canEdit : true);
  const readOnly = !canEdit;
  const backHref = (plan?.memberId ?? memberId) ? `/admin/alunos/${plan?.memberId ?? memberId}?aba=treino` : '/admin/treinos';

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const updateDay = (index: number, fn: (day: DayDraft) => DayDraft) =>
    setDraft((d) => ({ ...d, days: d.days.map((day, i) => (i === index ? fn(day) : day)) }));
  const updateItem = (index: number, key: string, patch: Partial<ItemDraft>) =>
    updateDay(index, (day) => ({ ...day, items: day.items.map((item) => (item.key === key ? { ...item, ...patch } : item)) }));
  const moveItem = (index: number, from: number, to: number) => updateDay(index, (day) => {
    const items = [...day.items];
    const [moved] = items.splice(from, 1);
    items.splice(to, 0, moved!);
    return { ...day, items };
  });
  const addDay = () => setDraft((d) => {
    const used = new Set(d.days.map((day) => day.label));
    const label = [...LETTERS].find((l) => !used.has(l))!;
    setActiveDay(d.days.length);
    return { ...d, days: [...d.days, { key: newKey(), label, name: '', items: [] }] };
  });
  const removeDay = (index: number) => {
    setDraft((d) => ({ ...d, days: d.days.filter((_, i) => i !== index) }));
    setActiveDay((i) => Math.max(0, i >= index ? i - 1 : i));
  };
  const addExercise = (exercise: WorkoutExerciseRef) => updateDay(activeDay, (day) => ({
    ...day,
    items: [...day.items, { key: newKey(), exercise, sets: '3', reps: '10-12', load: '', rest: '60', method: 'NORMAL', tempo: '', notes: '' }],
  }));

  async function save() {
    const input = toInput(draft);
    setErrors({}); setNotice(null);
    if (typeof input === 'string') { setMessage(input); return; }
    setMessage(null); setSaving(true);
    try {
      if (plan) {
        adopt(await workoutsApi.save(plan.id, input));
        setNotice(e.saved);
      } else {
        const created = await workoutsApi.create({ ...input, memberId: memberId ?? null });
        setSaved(fingerprint(draft));
        dirtyRef.current = false;
        router.replace(`/admin/treinos/${created.id}`);
      }
    } catch (error) {
      const feedback = apiErrorFeedback(error);
      setErrors(feedback.fieldErrors); setMessage(feedback.message);
    } finally {
      setSaving(false);
    }
  }

  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage(null); setNotice(null);
    try { await action(); } catch (error) { setMessage(apiErrorFeedback(error).message); } finally { setBusy(false); }
  }

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.WORKOUTS_READ} />;
  if (planId && remote.error) return <AdminErrorState error={remote.error} onRetry={() => void remote.reload()} />;
  if (planId && !plan) return <AdminLoadingState />;

  const day = draft.days[activeDay];
  const title = plan
    ? plan.name
    : memberName ? fillTemplate(e.newMemberTitle, { name: memberName }) : isTemplate ? e.newTemplateTitle : e.newTitle;
  const validity = plan ? validityText(plan) : null;
  const textareaClass = 'w-full rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-2.5 text-[14px] text-[var(--shapeiro-ink)] placeholder:text-[var(--shapeiro-ink-muted)] hover:border-[var(--shapeiro-border-strong)] focus:border-[var(--shapeiro-ink)] focus:bg-[var(--shapeiro-card)] focus:outline-none disabled:opacity-60';

  return (
    <div className="flex flex-col gap-5">
      <Link href={backHref} className="inline-flex items-center gap-1.5 print:hidden text-[13px] text-[var(--shapeiro-ink-muted)] hover:text-[var(--shapeiro-ink)]">
        <ChevronLeftIcon size={14} /> {(plan?.memberId ?? memberId) ? e.backToMember : e.back}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div className="min-w-0">
          {isTemplate ? (
            <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--shapeiro-ink-muted)]">{copy.template}</p>
          ) : memberName ? (
            <Link href={backHref} className="text-[13px] font-medium text-[var(--shapeiro-ink-muted)] underline-offset-2 hover:text-[var(--shapeiro-ink)] hover:underline">
              {fillTemplate(e.forMember, { name: memberName })}
            </Link>
          ) : null}
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]" data-testid="workout-title">{title}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-[var(--shapeiro-ink-muted)]">
            {plan && !plan.isTemplate && (
              <StatusPill tone={plan.status === 'ACTIVE' ? 'positive' : 'warning'}>{plan.status === 'ACTIVE' ? copy.active : copy.archived}</StatusPill>
            )}
            {validity && <span>{validity}</span>}
            {dirty && <span className="text-[var(--shapeiro-accent)]">{e.unsaved}</span>}
          </div>
        </div>
        {plan && (
          <div className="flex flex-wrap gap-2">
            {mode === 'sheet' ? (
              <Button variant="secondary" onClick={() => window.print()} data-testid="workout-print">{copy.sheet.print}</Button>
            ) : null}
            {canEdit && (mode === 'sheet' ? (
              <Button variant="secondary" leftIcon={<PencilIcon size={14} />} onClick={() => setMode('edit')} data-testid="workout-edit">{copy.sheet.edit}</Button>
            ) : (
              <Button variant="secondary" onClick={() => setMode('sheet')} data-testid="workout-view-sheet">{copy.sheet.view}</Button>
            ))}
            {canWrite && plan.isTemplate && !plan.canEdit && (
              <Button variant="secondary" loading={busy} onClick={() => void run(async () => {
                const copyOf = await workoutsApi.saveAsTemplate(plan.id); router.push(`/admin/treinos/${copyOf.id}`);
              })} data-testid="workout-copy-template">{copy.actions.copyForMe}</Button>
            )}
            {canWrite && plan.isTemplate && (
              <Button variant="primary" onClick={() => setDialog('prescribe')} disabled={dirty} data-testid="workout-prescribe">{copy.actions.prescribe}</Button>
            )}
            {canWrite && !plan.isTemplate && plan.status === 'ACTIVE' && (
              <Button variant="primary" onClick={() => setDialog('log')} disabled={dirty} data-testid="workout-log">{copy.actions.logSession}</Button>
            )}
            {canWrite && mode === 'edit' && !plan.isTemplate && (
              <Button variant="secondary" loading={busy} disabled={dirty} onClick={() => void run(async () => {
                await workoutsApi.saveAsTemplate(plan.id); setNotice(copy.actions.savedAsTemplate);
              })}>{copy.actions.saveAsTemplate}</Button>
            )}
            {canWrite && mode === 'edit' && !plan.isTemplate && (
              <Button variant="secondary" loading={busy} disabled={dirty} onClick={() => void run(async () => {
                const next = plan.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
                adopt(await workoutsApi.setStatus(plan.id, next));
                setNotice(next === 'ACTIVE' ? copy.actions.activated : copy.actions.archivedNotice);
              })}>{plan.status === 'ACTIVE' ? copy.actions.archive : copy.actions.activate}</Button>
            )}
            {canEdit && mode === 'edit' && <Button variant="ghost" leftIcon={<TrashIcon size={14} />} onClick={() => setDialog('delete')}>{copy.actions.remove}</Button>}
          </div>
        )}
      </div>

      {notice && <div className="print:hidden"><AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} /></div>}
      {readOnly && mode === 'edit' && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{e.readOnly}</p>}

      {mode === 'sheet' && plan ? (
        <>
          {message && <FormAlert message={message} />}
          {dirty && <p className="text-[13px] text-[var(--shapeiro-accent)] print:hidden">{copy.sheet.unsavedHint}</p>}
          <WorkoutSheet plan={plan} gymName={gymName} />
        </>
      ) : (
      <BandCard>
        {message && <FormAlert message={message} />}
        <fieldset disabled={readOnly} className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="md:col-span-2">
            <Input label={e.name} placeholder={e.namePlaceholder} value={draft.name} error={errors.name} maxLength={120}
              onChange={(ev) => set('name', ev.target.value)} data-testid="workout-name" />
          </div>
          <Select label={e.goal} value={draft.goal} onChange={(ev) => set('goal', ev.target.value as WorkoutGoal)}>
            {WORKOUT_GOALS.map((g) => <option key={g} value={g}>{copy.goal[g]}</option>)}
          </Select>
          <Select label={e.level} value={draft.level} onChange={(ev) => set('level', ev.target.value as WorkoutLevel)}>
            {WORKOUT_LEVELS.map((l) => <option key={l} value={l}>{copy.level[l]}</option>)}
          </Select>
          {isTemplate && (
            <label className="flex items-start justify-between gap-3 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-3 md:col-span-2 xl:col-span-4">
              <span>
                <span className="block text-[14px] font-medium text-[var(--shapeiro-ink)]">{copy.shareLabel}</span>
                <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.shareHint}</span>
              </span>
              <Switch label={copy.shareLabel} checked={draft.shared} disabled={readOnly} onCheckedChange={(v) => set('shared', v)} />
            </label>
          )}
          {!isTemplate && (
            <>
              <Input label={e.startsOn} type="date" value={draft.startsOn} error={errors.startsOn} onChange={(ev) => set('startsOn', ev.target.value)} />
              <Input label={e.endsOn} type="date" value={draft.endsOn} error={errors.endsOn} onChange={(ev) => set('endsOn', ev.target.value)} />
            </>
          )}
          <label className={`flex flex-col gap-1.5 ${isTemplate ? 'md:col-span-2 xl:col-span-4' : 'md:col-span-2'}`}>
            <span className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{e.notes}</span>
            <textarea rows={2} value={draft.notes} maxLength={2000} placeholder={e.notesPlaceholder}
              onChange={(ev) => set('notes', ev.target.value)} className={textareaClass} />
          </label>
        </fieldset>

        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={copy.title}>
          {draft.days.map((d, i) => (
            <button key={d.key} type="button" role="tab" aria-selected={i === activeDay} onClick={() => setActiveDay(i)}
              data-testid={`workout-day-${d.label}`}
              className={`h-9 rounded-full px-4 text-[13px] font-medium transition-colors ${i === activeDay
                ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]'
                : 'border border-[var(--shapeiro-border)] text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
              {fillTemplate(e.dayTab, { label: d.label })} <span className="tabular-nums opacity-70">· {d.items.length}</span>
            </button>
          ))}
          {canEdit && draft.days.length < WORKOUT_LIMITS.days && (
            <Button variant="ghost" size="sm" leftIcon={<PlusIcon size={14} />} onClick={addDay} data-testid="workout-add-day">{e.addDay}</Button>
          )}
        </div>

        {day && (
          <InnerCard className="flex flex-col gap-4" role="tabpanel">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1">
                <Input label={fillTemplate(e.dayName, { label: day.label })} placeholder={e.dayNamePlaceholder} value={day.name} maxLength={80}
                  disabled={readOnly} onChange={(ev) => updateDay(activeDay, (d) => ({ ...d, name: ev.target.value }))} />
              </div>
              {canEdit && draft.days.length > 1 && (
                <Button variant="ghost" size="sm" leftIcon={<TrashIcon size={14} />}
                  onClick={() => (day.items.length ? setDialog({ removeDay: activeDay }) : removeDay(activeDay))}>
                  {fillTemplate(e.removeDay, { label: day.label })}
                </Button>
              )}
            </div>

            {day.items.length === 0 ? (
              <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{e.emptyDay}</p>
            ) : (
              <ol className="flex flex-col gap-3" data-testid="workout-items">
                {day.items.map((item, index) => (
                  <li key={item.key} className="flex flex-col gap-3 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-3"
                    data-testid="workout-item">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="w-5 text-center text-[13px] font-semibold tabular-nums text-[var(--shapeiro-ink-muted)]">{index + 1}</span>
                      <ExerciseThumb exercise={item.exercise} />
                      <p className="min-w-[9rem] flex-1 text-[14px] font-medium text-[var(--shapeiro-ink)]">{item.exercise.name}</p>
                      {canEdit && (
                        <div className="ml-auto flex gap-1">
                          <Button variant="ghost" size="sm" aria-label={fillTemplate(e.moveUp, { name: item.exercise.name })} disabled={index === 0}
                            onClick={() => moveItem(activeDay, index, index - 1)}><ArrowUpIcon size={14} /></Button>
                          <Button variant="ghost" size="sm" aria-label={fillTemplate(e.moveDown, { name: item.exercise.name })} disabled={index === day.items.length - 1}
                            onClick={() => moveItem(activeDay, index, index + 1)}><ArrowDownIcon size={14} /></Button>
                          <Button variant="ghost" size="sm" aria-label={fillTemplate(e.removeItem, { name: item.exercise.name })}
                            onClick={() => updateDay(activeDay, (d) => ({ ...d, items: d.items.filter((i) => i.key !== item.key) }))}><TrashIcon size={14} /></Button>
                        </div>
                      )}
                    </div>
                    <fieldset disabled={readOnly} className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                      <legend className="sr-only">{item.exercise.name}</legend>
                      <Input label={e.sets} inputMode="numeric" value={item.sets} onChange={(ev) => updateItem(activeDay, item.key, { sets: ev.target.value })} />
                      <Input label={e.reps} placeholder={e.repsPlaceholder} value={item.reps} maxLength={20}
                        onChange={(ev) => updateItem(activeDay, item.key, { reps: ev.target.value })} />
                      <Input label={e.load} inputMode="decimal" value={item.load} onChange={(ev) => updateItem(activeDay, item.key, { load: ev.target.value })} />
                      <Input label={e.rest} inputMode="numeric" value={item.rest} onChange={(ev) => updateItem(activeDay, item.key, { rest: ev.target.value })} />
                      <Select label={e.method} value={item.method} onChange={(ev) => updateItem(activeDay, item.key, { method: ev.target.value as WorkoutMethod })}>
                        {WORKOUT_METHODS.map((m) => <option key={m} value={m}>{copy.method[m]}</option>)}
                      </Select>
                      <Input label={e.tempo} placeholder={e.tempoPlaceholder} value={item.tempo} maxLength={20}
                        onChange={(ev) => updateItem(activeDay, item.key, { tempo: ev.target.value })} />
                      <div className="col-span-2 sm:col-span-3 lg:col-span-6">
                        <Input label={e.itemNotes} value={item.notes} maxLength={500}
                          onChange={(ev) => updateItem(activeDay, item.key, { notes: ev.target.value })} />
                      </div>
                    </fieldset>
                  </li>
                ))}
              </ol>
            )}
            {canEdit && day.items.length < WORKOUT_LIMITS.itemsPerDay && (
              <div>
                <Button variant="secondary" leftIcon={<PlusIcon size={14} />} onClick={() => setPicker(true)} data-testid="workout-add-exercise">
                  {e.addExercise}
                </Button>
              </div>
            )}
          </InnerCard>
        )}

        {canEdit && (
          <div className="flex items-center justify-end gap-3">
            <Button variant="primary" loading={saving} disabled={!dirty && Boolean(plan)} onClick={() => void save()} data-testid="workout-save">
              {saving ? e.saving : e.save}
            </Button>
          </div>
        )}
      </BandCard>
      )}

      {day && <ExercisePickerDrawer open={picker} dayLabel={day.label} onClose={() => setPicker(false)} onPick={addExercise} />}
      {plan && (
        <>
          <PrescribeDrawer open={dialog === 'prescribe'} plan={plan} onClose={() => setDialog(null)}
            onDone={(created) => { setDialog(null); router.push(`/admin/treinos/${created.id}`); }} />
          <LogSessionDrawer open={dialog === 'log'} plan={plan} onClose={() => setDialog(null)}
            onSaved={() => { setDialog(null); setNotice(copy.session.saved); }} />
          <ConfirmDialog open={dialog === 'delete'} tone="danger" title={fillTemplate(copy.actions.removeTitle, { name: plan.name })}
            description={copy.actions.removeDescription} confirmLabel={copy.actions.remove} loading={busy}
            onCancel={() => setDialog(null)}
            onConfirm={() => void run(async () => {
              await workoutsApi.remove(plan.id);
              setDialog(null);
              router.push(backHref);
            })} />
        </>
      )}
      <ConfirmDialog open={typeof dialog === 'object' && dialog !== null} tone="danger"
        title={typeof dialog === 'object' && dialog ? fillTemplate(e.removeDay, { label: draft.days[dialog.removeDay]?.label ?? '' }) : ''}
        description={e.removeDayDescription}
        confirmLabel={copy.actions.remove}
        onCancel={() => setDialog(null)}
        onConfirm={() => { if (typeof dialog === 'object' && dialog) removeDay(dialog.removeDay); setDialog(null); }} />
    </div>
  );
}
