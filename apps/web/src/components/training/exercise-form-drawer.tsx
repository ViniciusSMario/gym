'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  EQUIPMENT, EXERCISE_CATEGORIES, EXERCISE_MEDIA_MAX_BYTES, EXERCISE_MEDIA_MAX_PER_EXERCISE, EXERCISE_MEDIA_TYPES, MUSCLES,
} from '@shapeiro/contracts';
import type { Equipment, Exercise, ExerciseCategory, ExerciseMediaMimeType, Muscle, UpdateExerciseInput } from '@shapeiro/contracts';
import { Button, Drawer, Input, Select, TrashIcon, UploadIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { exerciseMediaSrc, exercisesApi } from '../../lib/api-exercises';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { FormAlert } from '../admin/form-alert';

const copy = ptBR.ops.exercises;
const f = copy.form;
const ACCEPT = Object.keys(EXERCISE_MEDIA_TYPES).join(',');

type Form = {
  name: string; category: ExerciseCategory; primaryMuscles: Muscle[]; secondaryMuscles: Muscle[];
  equipment: Equipment[]; instructions: string;
};

const toForm = (exercise: Exercise | null): Form => ({
  name: exercise?.name ?? '', category: exercise?.category ?? 'CHEST',
  primaryMuscles: exercise?.primaryMuscles ?? [], secondaryMuscles: exercise?.secondaryMuscles ?? [],
  equipment: exercise?.equipment ?? [], instructions: exercise?.instructions ?? '',
});

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((item) => b.includes(item));

function ChipToggles<T extends string>({ label, options, labels, value, onChange, testId }: {
  label: string; options: readonly T[]; labels: Record<T, string>; value: T[]; onChange: (next: T[]) => void; testId: string;
}) {
  return (
    <fieldset className="flex flex-col gap-2" data-testid={testId}>
      <legend className="mb-2 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const on = value.includes(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((v) => v !== option) : [...value, option])}
              className={`rounded-full border px-2.5 py-1 text-[12px] transition-[background-color,border-color,color] duration-150 ${on
                ? 'border-[var(--shapeiro-ink)] bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]'
                : 'border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)] hover:border-[var(--shapeiro-border-strong)]'}`}
            >
              {labels[option]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

interface PendingFile { key: string; file: File; preview: string }

export function ExerciseFormDrawer({ exercise, open, onClose, onSaved }: {
  exercise: Exercise | null; open: boolean; onClose: () => void; onSaved: (exercise: Exercise, mode: 'create' | 'edit') => void;
}) {
  const [form, setForm] = useState<Form>(toForm(exercise));
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [removedMedia, setRemovedMedia] = useState<string[]>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'uploading'>('idle');
  const fileInput = useRef<HTMLInputElement>(null);
  const instructionsId = useId();

  useEffect(() => {
    if (!open) return;
    setForm(toForm(exercise)); setPendingFiles([]); setRemovedMedia([]); setErrors({}); setMessage(null); setStatus('idle');
  }, [open, exercise]);
  useEffect(() => () => pendingFiles.forEach((p) => URL.revokeObjectURL(p.preview)), [pendingFiles]);

  const keptMedia = useMemo(() => (exercise?.media ?? []).filter((m) => !removedMedia.includes(m.id)), [exercise, removedMedia]);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const addFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const accepted: PendingFile[] = [];
    for (const file of Array.from(files)) {
      const kind = EXERCISE_MEDIA_TYPES[file.type as ExerciseMediaMimeType];
      if (!kind) { setMessage(fillTemplate(f.badType, { name: file.name })); continue; }
      if (file.size > EXERCISE_MEDIA_MAX_BYTES[kind]) { setMessage(fillTemplate(f.tooLarge, { name: file.name })); continue; }
      if (keptMedia.length + pendingFiles.length + accepted.length >= EXERCISE_MEDIA_MAX_PER_EXERCISE) { setMessage(f.tooMany); break; }
      accepted.push({ key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`, file, preview: URL.createObjectURL(file) });
    }
    if (accepted.length) setPendingFiles((prev) => [...prev, ...accepted]);
    if (fileInput.current) fileInput.current.value = '';
  };

  const save = async () => {
    const next: FieldErrors = {};
    if (form.name.trim().length < 2) next.name = ptBR.validation.required;
    if (Object.keys(next).length) { setErrors(next); return; }
    setStatus('saving'); setMessage(null); setErrors({});
    try {
      let saved: Exercise;
      if (exercise) {
        const patch: UpdateExerciseInput = {};
        if (form.name.trim() !== exercise.name) patch.name = form.name.trim();
        if (form.category !== exercise.category) patch.category = form.category;
        if (!sameList(form.primaryMuscles, exercise.primaryMuscles)) patch.primaryMuscles = form.primaryMuscles;
        if (!sameList(form.secondaryMuscles, exercise.secondaryMuscles)) patch.secondaryMuscles = form.secondaryMuscles;
        if (!sameList(form.equipment, exercise.equipment)) patch.equipment = form.equipment;
        if ((form.instructions.trim() || null) !== exercise.instructions) patch.instructions = form.instructions.trim() || null;
        saved = Object.keys(patch).length ? await exercisesApi.update(exercise.id, patch) : exercise;
      } else {
        saved = await exercisesApi.create({
          name: form.name.trim(), category: form.category, primaryMuscles: form.primaryMuscles,
          secondaryMuscles: form.secondaryMuscles, equipment: form.equipment, instructions: form.instructions.trim() || null,
        });
      }
      if (removedMedia.length || pendingFiles.length) setStatus('uploading');
      for (const mediaId of removedMedia) saved = await exercisesApi.removeMedia(saved.id, mediaId);
      for (const pending of pendingFiles) saved = await exercisesApi.uploadMedia(saved.id, pending.file);
      onSaved(saved, exercise ? 'edit' : 'create');
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setMessage(feedback.message); setErrors(feedback.fieldErrors);
    } finally {
      setStatus('idle');
    }
  };

  const pending = status !== 'idle';
  const mediaCount = keptMedia.length + pendingFiles.length;

  return (
    <Drawer
      open={open}
      title={exercise ? f.editTitle : f.createTitle}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={pending}>{ptBR.common.cancel}</Button>
          <Button variant="primary" loading={pending} onClick={() => void save()} data-testid="exercise-form-submit">
            {status === 'uploading' ? f.uploading : status === 'saving' ? f.saving : f.save}
          </Button>
        </div>
      }
    >
      <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {message && <FormAlert message={message} />}
        <Input label={f.name} name="name" placeholder={f.namePlaceholder} value={form.name} error={errors.name}
          onChange={(e) => set('name', e.target.value)} maxLength={120} />
        <Select label={f.category} value={form.category} onChange={(e) => set('category', e.target.value as ExerciseCategory)}>
          {EXERCISE_CATEGORIES.map((c) => <option key={c} value={c}>{copy.category[c]}</option>)}
        </Select>
        <ChipToggles label={f.primary} options={MUSCLES} labels={copy.muscle} value={form.primaryMuscles}
          onChange={(v) => set('primaryMuscles', v)} testId="exercise-primary-muscles" />
        <ChipToggles label={f.secondary} options={MUSCLES} labels={copy.muscle} value={form.secondaryMuscles}
          onChange={(v) => set('secondaryMuscles', v)} testId="exercise-secondary-muscles" />
        <ChipToggles label={f.equipment} options={EQUIPMENT} labels={copy.equipment} value={form.equipment}
          onChange={(v) => set('equipment', v)} testId="exercise-equipment" />
        <div className="flex flex-col gap-1.5">
          <label htmlFor={instructionsId} className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{f.instructions}</label>
          <textarea
            id={instructionsId}
            value={form.instructions}
            onChange={(e) => set('instructions', e.target.value)}
            placeholder={f.instructionsPlaceholder}
            maxLength={4000}
            rows={4}
            className="w-full rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-2.5 text-[14px] text-[var(--shapeiro-ink)] placeholder:text-[var(--shapeiro-ink-muted)] transition-[border-color,background-color] duration-150 hover:border-[var(--shapeiro-border-strong)] focus:border-[var(--shapeiro-ink)] focus:bg-[var(--shapeiro-card)] focus:outline-none"
          />
        </div>

        <section className="flex flex-col gap-2.5">
          <div>
            <h3 className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{f.media}</h3>
            <p className="mt-0.5 text-[12px] text-[var(--shapeiro-ink-muted)]">{f.mediaHint}</p>
          </div>
          {mediaCount > 0 && (
            <ul className="grid grid-cols-2 gap-2" data-testid="exercise-form-media">
              {keptMedia.map((media, index) => (
                <li key={media.id} className="relative overflow-hidden rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-white">
                  {media.kind === 'VIDEO'
                    ? <video src={exerciseMediaSrc(media.url)} className="aspect-[4/3] w-full object-contain" muted playsInline preload="metadata" />
                    // eslint-disable-next-line @next/next/no-img-element -- URL assinada da API
                    : <img src={exerciseMediaSrc(media.url)} alt="" className="aspect-[4/3] w-full object-contain" />}
                  <button type="button" onClick={() => setRemovedMedia((prev) => [...prev, media.id])}
                    aria-label={fillTemplate(f.removeMedia, { n: index + 1 })}
                    className="absolute right-1.5 top-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)] shadow-sm">
                    <TrashIcon size={13} />
                  </button>
                </li>
              ))}
              {pendingFiles.map((item, index) => (
                <li key={item.key} className="relative overflow-hidden rounded-[var(--shapeiro-radius-control)] border border-dashed border-[var(--shapeiro-border-strong)] bg-white">
                  {item.file.type.startsWith('video/')
                    ? <video src={item.preview} className="aspect-[4/3] w-full object-contain" muted playsInline preload="metadata" />
                    // eslint-disable-next-line @next/next/no-img-element -- prévia local do arquivo escolhido
                    : <img src={item.preview} alt="" className="aspect-[4/3] w-full object-contain" />}
                  <span className="absolute bottom-1.5 left-1.5 rounded-full bg-[var(--shapeiro-card)] px-2 py-0.5 text-[11px] text-[var(--shapeiro-ink-soft)]">{f.pendingMedia}</span>
                  <button type="button" onClick={() => setPendingFiles((prev) => prev.filter((p) => p.key !== item.key))}
                    aria-label={fillTemplate(f.removeMedia, { n: keptMedia.length + index + 1 })}
                    className="absolute right-1.5 top-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)] shadow-sm">
                    <TrashIcon size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <input ref={fileInput} type="file" accept={ACCEPT} multiple hidden onChange={(e) => addFiles(e.target.files)} data-testid="exercise-media-input" />
          {mediaCount < EXERCISE_MEDIA_MAX_PER_EXERCISE && (
            <div>
              <Button variant="secondary" size="sm" leftIcon={<UploadIcon size={14} />} onClick={() => fileInput.current?.click()} disabled={pending}>
                {f.addMedia}
              </Button>
            </div>
          )}
        </section>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Drawer>
  );
}
