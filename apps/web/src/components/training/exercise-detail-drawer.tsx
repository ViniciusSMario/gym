'use client';

import { useState } from 'react';
import type { Exercise } from '@shapeiro/contracts';
import { Button, ConfirmDialog, Drawer, PencilIcon, StatusPill, TrashIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { exercisesApi } from '../../lib/api-exercises';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { ExerciseAnimation } from './exercise-media';

const copy = ptBR.ops.exercises;
const d = copy.detail;

function Chips({ items }: { items: string[] }) {
  if (items.length === 0) return <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{d.none}</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <li key={item} className="rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-2.5 py-1 text-[12px] text-[var(--shapeiro-ink-soft)]">
          {item}
        </li>
      ))}
    </ul>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[12px] font-medium text-[var(--shapeiro-ink-muted)]">{title}</h3>
      {children}
    </section>
  );
}

export function ExerciseDetailDrawer({ exercise, canWrite, onClose, onEdit, onRemoved }: {
  exercise: Exercise | null;
  canWrite: boolean;
  onClose: () => void;
  onEdit: (exercise: Exercise) => void;
  onRemoved: () => void;
}) {
  const [removing, setRemoving] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = canWrite && exercise?.source === 'CUSTOM';
  const credits = exercise
    ? [exercise.credit, ...exercise.media.map((m) => m.credit)].some(Boolean)
    : false;

  return (
    <>
      <Drawer
        open={exercise !== null}
        title={exercise?.name ?? ''}
        subtitle={exercise ? copy.category[exercise.category] : undefined}
        onClose={onClose}
        footer={editable && exercise ? (
          <div className="flex justify-between gap-2">
            <Button variant="ghost" leftIcon={<TrashIcon size={14} />} onClick={() => { setError(null); setRemoving(true); }} data-testid="exercise-remove">
              {d.remove}
            </Button>
            <Button variant="primary" leftIcon={<PencilIcon size={14} />} onClick={() => onEdit(exercise)} data-testid="exercise-edit">{d.edit}</Button>
          </div>
        ) : undefined}
      >
        {exercise && (
          <div className="flex flex-col gap-5" data-testid="exercise-detail">
            <ExerciseAnimation exercise={exercise} variant="detail" />
            {exercise.source === 'CUSTOM' ? (
              <div><StatusPill tone="positive">{copy.customBadge}</StatusPill></div>
            ) : canWrite ? (
              <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{d.readOnly}</p>
            ) : null}
            <Section title={d.primary}><Chips items={exercise.primaryMuscles.map((m) => copy.muscle[m])} /></Section>
            {exercise.secondaryMuscles.length > 0 && (
              <Section title={d.secondary}><Chips items={exercise.secondaryMuscles.map((m) => copy.muscle[m])} /></Section>
            )}
            <Section title={d.equipment}><Chips items={exercise.equipment.map((k) => copy.equipment[k])} /></Section>
            {exercise.instructions && (
              <Section title={d.instructions}>
                <p className="whitespace-pre-line text-[14px] leading-relaxed text-[var(--shapeiro-ink-soft)]">{exercise.instructions}</p>
              </Section>
            )}
            {credits && (
              <Section title={d.credits}>
                <ul className="flex flex-col gap-1 text-[12px] leading-relaxed text-[var(--shapeiro-ink-muted)]" data-testid="exercise-credits">
                  {exercise.credit && (
                    <li>{fillTemplate(d.dataCredit, { authors: exercise.credit.authors.join(', '), license: exercise.credit.license })}</li>
                  )}
                  {exercise.media.map((m, index) => m.credit && (
                    <li key={m.id}>{fillTemplate(d.mediaCredit, { n: index + 1, authors: m.credit.authors.join(', '), license: m.credit.license })}</li>
                  ))}
                  {exercise.credit?.sourceUrl && (
                    <li>
                      <a href={exercise.credit.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{d.source}</a>
                    </li>
                  )}
                </ul>
              </Section>
            )}
          </div>
        )}
      </Drawer>
      <ConfirmDialog
        open={removing && exercise !== null}
        title={fillTemplate(d.removeTitle, { name: exercise?.name ?? '' })}
        description={d.removeDescription}
        confirmLabel={d.remove}
        cancelLabel={ptBR.common.cancel}
        tone="danger"
        loading={pending}
        error={error}
        onCancel={() => setRemoving(false)}
        onConfirm={() => {
          if (!exercise) return;
          setPending(true);
          exercisesApi.remove(exercise.id)
            .then(() => { setRemoving(false); onRemoved(); })
            .catch((err) => setError(apiErrorFeedback(err).message))
            .finally(() => setPending(false));
        }}
      />
    </>
  );
}
