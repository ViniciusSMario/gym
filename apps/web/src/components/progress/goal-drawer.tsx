'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BODY_SITES, GOAL_TYPES, GOAL_UNITS, PERMISSIONS } from '@shapeiro/contracts';
import type { BodySite, GoalType, PersonalRecord } from '@shapeiro/contracts';
import { Button, Drawer, Input, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { assessmentsApi } from '../../lib/api-assessments';
import { progressApi } from '../../lib/api-progress';
import { workoutsApi } from '../../lib/api-workouts';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { useSession } from '../session-provider';

const copy = ptBR.ops.progress.goals;
const f = copy.form;
const BODY_TYPES: GoalType[] = ['WEIGHT', 'BODY_FAT', 'MEASUREMENT'];
const textareaClass = 'w-full rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-2.5 text-[14px] text-[var(--shapeiro-ink)] placeholder:text-[var(--shapeiro-ink-muted)] hover:border-[var(--shapeiro-border-strong)] focus:border-[var(--shapeiro-ink)] focus:bg-[var(--shapeiro-card)] focus:outline-none';

export const fmtValue = (value: number, unit: 'kg' | '%' | 'cm' | null) =>
  `${value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`;

/** "84,5" ou "84.5" → 84.5; vazio → null; texto inválido → NaN (a API devolve a mensagem). */
function parseDecimal(text: string): number | null {
  const clean = text.trim().replace(/\s/g, '').replace(',', '.');
  return clean ? Number(clean) : null;
}

export function GoalDrawer({ open, memberId, records, onClose, onCreated }: {
  open: boolean; memberId: string; records: PersonalRecord[]; onClose: () => void; onCreated: () => void;
}) {
  const { user } = useSession();
  const canSeeBody = hasPermission(user, PERMISSIONS.ASSESSMENTS_READ);
  const types = GOAL_TYPES.filter((t) => canSeeBody || !BODY_TYPES.includes(t));
  const [type, setType] = useState<GoalType>(types[0]!);
  const [site, setSite] = useState<BodySite>('WAIST');
  const [exerciseId, setExerciseId] = useState('');
  const [target, setTarget] = useState('');
  const [title, setTitle] = useState('');
  const [deadline, setDeadline] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    if (!open) return;
    setType(types[0]!); setTarget(''); setTitle(''); setDeadline(''); setNotes(''); setMessage(null); setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const bodyLoader = useCallback((signal?: AbortSignal) => assessmentsApi.list(memberId, signal), [memberId]);
  const body = useApiResource(bodyLoader, [memberId], open && canSeeBody);
  const planLoader = useCallback(async (signal?: AbortSignal) => {
    const list = await workoutsApi.list({ scope: 'members', memberId, status: 'ACTIVE', pageSize: 1 }, signal);
    return list.items[0] ? workoutsApi.get(list.items[0].id, signal) : null;
  }, [memberId]);
  const plan = useApiResource(planLoader, [memberId], open);

  const exercises = useMemo(() => {
    const map = new Map<string, string>(records.map((r) => [r.exerciseId, r.exerciseName]));
    for (const day of plan.data?.days ?? []) for (const item of day.items) if (!map.has(item.exercise.id)) map.set(item.exercise.id, item.exercise.name);
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [records, plan.data]);
  useEffect(() => {
    if (!exercises.some((e) => e.id === exerciseId)) setExerciseId(exercises[0]?.id ?? '');
  }, [exercises, exerciseId]);

  const unit = GOAL_UNITS[type];
  const latest = body.data?.items[0] ?? null;
  const start: number | null = (() => {
    switch (type) {
      case 'WEIGHT': return latest?.weightKg ?? null;
      case 'BODY_FAT': return latest?.composition.bodyFatPercent ?? null;
      case 'MEASUREMENT': return latest?.measurements[site] ?? null;
      case 'LIFT': return records.find((r) => r.exerciseId === exerciseId)?.bestLoadKg ?? null;
      default: return null;
    }
  })();
  const noExercise = type === 'LIFT' && exercises.length === 0;

  async function submit() {
    // Obrigatórios conferidos aqui; o resto (casas decimais, faixa, prazo) vem da API.
    const missing: FieldErrors = type === 'CUSTOM'
      ? (title.trim() ? {} : { title: f.required.title })
      : (target.trim() ? {} : { targetValue: f.required.target });
    if (Object.keys(missing).length) { setErrors(missing); setMessage(Object.values(missing)[0]!); return; }
    setBusy(true); setMessage(null); setErrors({});
    try {
      await progressApi.createGoal({
        memberId, type, title: title || null, deadline: deadline || null, notes: notes || null,
        site: type === 'MEASUREMENT' ? site : null,
        exerciseId: type === 'LIFT' ? exerciseId || null : null,
        targetValue: type === 'CUSTOM' ? null : parseDecimal(target),
      });
      onCreated();
    } catch (error) {
      const feedback = apiErrorFeedback(error);
      setMessage(feedback.message); setErrors(feedback.fieldErrors);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer open={open} title={f.title} onClose={onClose}
      footer={(
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{ptBR.common.cancel}</Button>
          <Button variant="primary" loading={busy} disabled={noExercise} onClick={() => void submit()} data-testid="goal-save">{f.save}</Button>
        </div>
      )}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }} data-testid="goal-form">
        {message && <FormAlert message={message} />}
        <Select label={f.type} value={type} onChange={(e) => setType(e.target.value as GoalType)} data-testid="goal-type">
          {types.map((t) => <option key={t} value={t}>{copy.type[t]}</option>)}
        </Select>
        {!canSeeBody && <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{f.bodyHidden}</p>}
        {type === 'MEASUREMENT' && (
          <Select label={f.site} value={site} onChange={(e) => setSite(e.target.value as BodySite)} data-testid="goal-site">
            {BODY_SITES.map((s) => <option key={s} value={s}>{ptBR.ops.assessments.site[s]}</option>)}
          </Select>
        )}
        {type === 'LIFT' && (noExercise ? (
          <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{f.exerciseEmpty}</p>
        ) : (
          <Select label={f.exercise} hint={f.exerciseHint} value={exerciseId} onChange={(e) => setExerciseId(e.target.value)}
            error={errors.exerciseId} data-testid="goal-exercise">
            {exercises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </Select>
        ))}
        {type !== 'CUSTOM' && (
          <Input label={fillTemplate(f.target, { unit: unit ?? '' })} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)}
            error={errors.targetValue} data-testid="goal-target"
            hint={start === null ? f.targetNoStart : fillTemplate(f.targetHint, { value: fmtValue(start, unit) })} />
        )}
        <Input label={type === 'CUSTOM' ? f.description : f.titleOptional} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)}
          placeholder={f.titlePlaceholder} error={errors.title} data-testid="goal-title" />
        <Input label={f.deadline} type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} error={errors.deadline} data-testid="goal-deadline" />
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-[var(--shapeiro-ink)]">{f.notes}</span>
          <textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} className={textareaClass} />
        </label>
      </form>
    </Drawer>
  );
}
