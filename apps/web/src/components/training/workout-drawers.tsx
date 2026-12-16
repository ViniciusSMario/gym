'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { EXERCISE_CATEGORIES } from '@shapeiro/contracts';
import type {
  Exercise, ExerciseCategory, MemberListItem, WorkoutExerciseRef, WorkoutPlan, WorkoutPlanSummary,
} from '@shapeiro/contracts';
import { Button, Drawer, DumbbellIcon, Input, SearchIcon, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { exerciseMediaSrc, exercisesApi } from '../../lib/api-exercises';
import { membersApi } from '../../lib/api-ops';
import { workoutsApi } from '../../lib/api-workouts';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { useDebounced } from '../ops/members-view';

const copy = ptBR.ops.workouts;

/** Miniatura do exercício (imagem do catálogo ou enviada pela academia). */
export function ExerciseThumb({ exercise, size = 48 }: { exercise: Pick<WorkoutExerciseRef, 'thumbUrl'>; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-[var(--shapeiro-border)] bg-white"
      style={{ width: size, height: size }}
    >
      {exercise.thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={exerciseMediaSrc(exercise.thumbUrl)} alt="" className="h-full w-full object-contain" loading="lazy" />
      ) : (
        <DumbbellIcon size={Math.round(size / 2.6)} className="text-[var(--shapeiro-ink-muted)]" />
      )}
    </span>
  );
}

export function exerciseToRef(exercise: Exercise): WorkoutExerciseRef {
  const image = exercise.media.find((m) => m.kind === 'IMAGE');
  return {
    id: exercise.id, name: exercise.name, category: exercise.category, source: exercise.source,
    thumbUrl: image?.url ?? null, hasVideo: exercise.media.some((m) => m.kind === 'VIDEO'),
  };
}

// --- Escolher exercício -----------------------------------------------------------------------

export function ExercisePickerDrawer({ open, dayLabel, onClose, onPick }: {
  open: boolean; dayLabel: string; onClose: () => void; onPick: (exercise: WorkoutExerciseRef) => void;
}) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<ExerciseCategory | ''>('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Exercise[]>([]);
  const [added, setAdded] = useState<string | null>(null);
  const q = useDebounced(search);
  useEffect(() => { setPage(1); }, [q, category]);
  useEffect(() => { if (open) { setAdded(null); } }, [open]);

  const loader = useCallback(
    (signal?: AbortSignal) => exercisesApi.list({ q: q || undefined, category: category || undefined, page, pageSize: 24 }, signal),
    [q, category, page],
  );
  const result = useApiResource(loader, [q, category, page], open);
  useEffect(() => {
    if (!result.data) return;
    setItems((prev) => (page === 1 ? result.data!.items : [...prev, ...result.data!.items.filter((e) => !prev.some((p) => p.id === e.id))]));
  }, [result.data, page]);
  const hasMore = result.data ? page < result.data.meta.totalPages : false;

  return (
    <Drawer open={open} title={fillTemplate(copy.picker.title, { label: dayLabel })} onClose={onClose}
      footer={<div className="flex justify-end"><Button variant="primary" onClick={onClose}>{ptBR.common.close}</Button></div>}>
      <div className="flex flex-col gap-4">
        <label className="flex h-11 items-center gap-2.5 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 focus-within:border-[var(--shapeiro-border-strong)]">
          <SearchIcon size={16} className="shrink-0 text-[var(--shapeiro-ink-muted)]" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={copy.picker.search}
            aria-label={copy.picker.search} autoFocus
            className="h-full w-full bg-transparent text-[14px] text-[var(--shapeiro-ink)] outline-none placeholder:text-[var(--shapeiro-ink-muted)]" />
        </label>
        <Select aria-label={ptBR.ops.exercises.allCategories} value={category} onChange={(e) => setCategory(e.target.value as ExerciseCategory | '')}>
          <option value="">{ptBR.ops.exercises.allCategories}</option>
          {EXERCISE_CATEGORIES.map((c) => <option key={c} value={c}>{ptBR.ops.exercises.category[c]}</option>)}
        </Select>
        {added && <p role="status" className="text-[13px] text-[var(--shapeiro-positive)]">{fillTemplate(copy.picker.added, { name: added })}</p>}
        {items.length === 0 && !result.loading ? (
          <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.picker.empty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]" data-testid="exercise-picker-list">
            {items.map((exercise) => {
              const ref = exerciseToRef(exercise);
              return (
                <li key={exercise.id} className="flex items-center gap-3 py-2.5">
                  <ExerciseThumb exercise={ref} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-medium text-[var(--shapeiro-ink)]">{exercise.name}</p>
                    <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{ptBR.ops.exercises.category[exercise.category]}</p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => { onPick(ref); setAdded(exercise.name); }}
                    aria-label={`${copy.picker.add} ${exercise.name}`}>
                    {copy.picker.add}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        {hasMore && (
          <Button variant="secondary" loading={result.loading} onClick={() => setPage((p) => p + 1)}>{copy.picker.more}</Button>
        )}
      </div>
    </Drawer>
  );
}

// --- Prescrever modelo para um aluno ----------------------------------------------------------

const memberName = (m: Pick<MemberListItem, 'fullName' | 'socialName'>) => m.socialName || m.fullName;

export function PrescribeDrawer({ open, plan, onClose, onDone }: {
  open: boolean; plan: Pick<WorkoutPlan, 'id' | 'name'>; onClose: () => void; onDone: (created: WorkoutPlan) => void;
}) {
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<MemberListItem | null>(null);
  const [startsOn, setStartsOn] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const q = useDebounced(search);
  useEffect(() => {
    if (!open) return;
    setSearch(''); setChosen(null); setStartsOn(''); setEndsOn(''); setErrors({}); setMessage(null); setSaving(false);
  }, [open]);
  const loader = useCallback((signal?: AbortSignal) => membersApi.list({ q, pageSize: 8 }, signal), [q]);
  const members = useApiResource(loader, [q], open && q.length >= 2 && !chosen);

  async function confirm() {
    if (!chosen) return;
    setSaving(true); setErrors({}); setMessage(null);
    try {
      onDone(await workoutsApi.prescribe(plan.id, { memberId: chosen.id, startsOn: startsOn || null, endsOn: endsOn || null }));
    } catch (error) {
      const feedback = apiErrorFeedback(error);
      setErrors(feedback.fieldErrors); setMessage(feedback.message); setSaving(false);
    }
  }

  return (
    <Drawer open={open} title={fillTemplate(copy.prescribe.title, { name: plan.name })} onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>{ptBR.common.cancel}</Button>
          <Button variant="primary" onClick={() => void confirm()} disabled={!chosen} loading={saving} data-testid="prescribe-confirm">
            {copy.prescribe.confirm}
          </Button>
        </div>
      }>
      <div className="flex flex-col gap-4">
        {message && <FormAlert message={message} />}
        {chosen ? (
          <div className="flex items-center justify-between gap-3 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-2.5">
            <p className="text-[14px] font-medium text-[var(--shapeiro-ink)]">{fillTemplate(copy.prescribe.chosen, { name: memberName(chosen) })}</p>
            <Button variant="ghost" size="sm" onClick={() => setChosen(null)}>{copy.prescribe.change}</Button>
          </div>
        ) : (
          <>
            <Input label={copy.prescribe.search} type="search" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus
              error={errors.memberId} data-testid="prescribe-member-search" />
            {q.length >= 2 && members.data && (
              members.data.items.length === 0 ? (
                <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.prescribe.noResults}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]">
                  {members.data.items.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                      <span className="text-[14px] text-[var(--shapeiro-ink)]">{memberName(m)}</span>
                      <Button variant="secondary" size="sm" onClick={() => setChosen(m)} aria-label={`${copy.prescribe.choose} ${memberName(m)}`}>
                        {copy.prescribe.choose}
                      </Button>
                    </li>
                  ))}
                </ul>
              )
            )}
          </>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Input label={copy.prescribe.startsOn} type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} error={errors.startsOn} />
          <Input label={copy.prescribe.endsOn} type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} error={errors.endsOn} />
        </div>
      </div>
    </Drawer>
  );
}

// --- Escolher modelo para um aluno ------------------------------------------------------------

export function TemplatePickerDrawer({ open, memberId, memberName: name, onClose, onDone }: {
  open: boolean; memberId: string; memberName: string; onClose: () => void; onDone: (created: WorkoutPlan) => void;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  useEffect(() => { if (open) { setMessage(null); setSavingId(null); } }, [open]);
  const loader = useCallback((signal?: AbortSignal) => workoutsApi.list({ scope: 'templates', pageSize: 100 }, signal), []);
  const templates = useApiResource(loader, [open], open);

  async function choose(template: WorkoutPlanSummary) {
    setSavingId(template.id); setMessage(null);
    try {
      onDone(await workoutsApi.prescribe(template.id, { memberId }));
    } catch (error) {
      setMessage(apiErrorFeedback(error).message); setSavingId(null);
    }
  }

  return (
    <Drawer open={open} title={fillTemplate(copy.member.templatesTitle, { name })} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {message && <FormAlert message={message} />}
        {templates.data && templates.data.items.length === 0 && (
          <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.member.noTemplates}</p>
        )}
        <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]">
          {templates.data?.items.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[14px] font-medium text-[var(--shapeiro-ink)]">{t.name}</p>
                <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">
                  {copy.goal[t.goal]} · {copy.level[t.level]} · {fillTemplate(copy.days, { labels: t.dayLabels.join(' · ') })}
                </p>
              </div>
              <Button variant="secondary" size="sm" loading={savingId === t.id} disabled={Boolean(savingId)}
                onClick={() => void choose(t)} aria-label={`${copy.prescribe.choose} ${t.name}`}>
                {copy.prescribe.choose}
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </Drawer>
  );
}

// --- Registrar treino feito -------------------------------------------------------------------

type SetDraft = { reps: string; load: string };

const nowLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const kgText = (kg: number | null) => (kg === null ? '' : String(kg).replace('.', ','));
export const parseKg = (text: string): number | null | 'invalid' => {
  const clean = text.trim().replace(',', '.');
  if (!clean) return null;
  const value = Number(clean);
  if (!Number.isFinite(value) || value < 0 || value > 1000 || Math.abs(Math.round(value * 100) - value * 100) > 1e-6) return 'invalid';
  return value;
};

export function LogSessionDrawer({ open, plan, onClose, onSaved }: {
  open: boolean; plan: WorkoutPlan | null; onClose: () => void; onSaved: () => void;
}) {
  const [dayId, setDayId] = useState('');
  const [performedAt, setPerformedAt] = useState(nowLocal());
  const [effort, setEffort] = useState('');
  const [notes, setNotes] = useState('');
  const [sets, setSets] = useState<Record<string, SetDraft[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const day = useMemo(() => plan?.days.find((d) => d.id === dayId) ?? null, [plan, dayId]);

  useEffect(() => {
    if (!open || !plan) return;
    setDayId(plan.days[0]?.id ?? ''); setPerformedAt(nowLocal()); setEffort(''); setNotes(''); setMessage(null); setSaving(false);
  }, [open, plan]);
  useEffect(() => {
    if (!day) return;
    setSets(Object.fromEntries(day.items.map((item) => {
      const reps = /^\d+$/.test(item.reps.trim()) ? item.reps.trim() : '';
      return [item.id, Array.from({ length: item.sets }, () => ({ reps, load: kgText(item.loadKg) }))];
    })));
  }, [day]);

  const update = (itemId: string, index: number, patch: Partial<SetDraft>) =>
    setSets((prev) => ({ ...prev, [itemId]: prev[itemId]!.map((s, i) => (i === index ? { ...s, ...patch } : s)) }));

  async function save() {
    if (!plan || !day) return;
    const payload: Array<{ itemId: string; setNumber: number; reps: number; loadKg: number | null }> = [];
    for (const item of day.items) {
      for (const [index, set] of (sets[item.id] ?? []).entries()) {
        if (!set.reps.trim()) continue;
        const reps = Number(set.reps);
        const load = parseKg(set.load);
        if (!Number.isInteger(reps) || reps < 0 || reps > 500) {
          setMessage(fillTemplate(copy.editor.invalidNumber, { name: item.exercise.name })); return;
        }
        if (load === 'invalid') { setMessage(fillTemplate(copy.editor.invalidLoad, { name: item.exercise.name })); return; }
        payload.push({ itemId: item.id, setNumber: index + 1, reps, loadKg: load });
      }
    }
    if (payload.length === 0) { setMessage(copy.session.nothing); return; }
    setSaving(true); setMessage(null);
    try {
      await workoutsApi.logSession({
        planId: plan.id, dayId: day.id, performedAt: new Date(performedAt).toISOString(),
        perceivedEffort: effort ? Number(effort) : null, notes: notes || null, sets: payload,
      });
      onSaved();
    } catch (error) {
      setMessage(apiErrorFeedback(error).message); setSaving(false);
    }
  }

  return (
    <Drawer open={open} title={copy.session.title} subtitle={plan?.memberName ?? undefined} onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>{ptBR.common.cancel}</Button>
          <Button variant="primary" loading={saving} onClick={() => void save()} data-testid="session-save">
            {saving ? copy.session.saving : copy.session.save}
          </Button>
        </div>
      }>
      {plan && (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {message && <FormAlert message={message} />}
          <div className="grid grid-cols-2 gap-3">
            <Select label={copy.session.day} value={dayId} onChange={(e) => setDayId(e.target.value)}>
              {plan.days.map((d) => <option key={d.id} value={d.id}>{d.label}{d.name ? ` — ${d.name}` : ''}</option>)}
            </Select>
            <Input label={copy.session.performedAt} type="datetime-local" value={performedAt} max={nowLocal()}
              onChange={(e) => setPerformedAt(e.target.value)} />
          </div>
          <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.session.hint}</p>
          {day?.items.map((item) => (
            <fieldset key={item.id} className="flex flex-col gap-2 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] p-3">
              <legend className="sr-only">{item.exercise.name}</legend>
              <div className="flex items-center gap-3">
                <ExerciseThumb exercise={item.exercise} size={40} />
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium text-[var(--shapeiro-ink)]">{item.exercise.name}</p>
                  <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">
                    {fillTemplate(copy.session.prescribed, { sets: item.sets, reps: item.reps, load: item.loadKg !== null ? ` · ${kgText(item.loadKg)} kg` : '' })}
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                {(sets[item.id] ?? []).map((set, index) => (
                  <div key={index} className="grid grid-cols-[64px_1fr_1fr] items-center gap-2">
                    <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.session.set, { n: index + 1 })}</span>
                    <input inputMode="numeric" value={set.reps} onChange={(e) => update(item.id, index, { reps: e.target.value })}
                      placeholder={copy.session.reps} aria-label={`${item.exercise.name} ${fillTemplate(copy.session.set, { n: index + 1 })} ${copy.session.reps}`}
                      className="h-9 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3 text-[14px] tabular-nums outline-none focus:border-[var(--shapeiro-ink)]" />
                    <input inputMode="decimal" value={set.load} onChange={(e) => update(item.id, index, { load: e.target.value })}
                      placeholder={copy.session.load} aria-label={`${item.exercise.name} ${fillTemplate(copy.session.set, { n: index + 1 })} ${copy.session.load}`}
                      className="h-9 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3 text-[14px] tabular-nums outline-none focus:border-[var(--shapeiro-ink)]" />
                  </div>
                ))}
              </div>
            </fieldset>
          ))}
          <Select label={copy.session.effort} value={effort} onChange={(e) => setEffort(e.target.value)}>
            <option value="">{copy.session.effortNone}</option>
            {Array.from({ length: 10 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
          </Select>
          <Input label={copy.session.notes} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
        </form>
      )}
    </Drawer>
  );
}
