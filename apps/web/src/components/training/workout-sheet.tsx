'use client';

import type { WorkoutItem, WorkoutPlan } from '@shapeiro/contracts';
import { GymArt } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, isoToBrDate } from '../../lib/ops-format';
import { ShapeiroMark } from '../brand/shapeiro-mark';
import { ExerciseThumb } from './workout-drawers';
import { GOAL_LOOK } from './workouts-view';

const copy = ptBR.ops.workouts;
const s = copy.sheet;
const WEEKS = 6;
const DAY_TINTS = ['dark', 'brand', 'sand', 'brand'] as const;

const kg = (value: number | null) => (value === null ? null : `${String(value).replace('.', ',')} kg`);
export function restText(seconds: number | null): string | null {
  if (seconds === null) return null;
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${m}min${String(rest).padStart(2, '0')}` : `${m}min`;
}

function Field({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={`flex flex-col gap-1 ${wide ? 'col-span-2' : ''}`}>
      <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--shapeiro-ink-muted)]">{label}</span>
      <span className="border-b border-dashed border-[var(--shapeiro-border-strong)] pb-1 text-[14px] font-medium text-[var(--shapeiro-ink)]">{value}</span>
    </div>
  );
}

function ItemDetails({ item }: { item: WorkoutItem }) {
  const bits = [
    item.method !== 'NORMAL' ? copy.method[item.method] : null,
    item.tempo ? fillTemplate(s.tempo, { value: item.tempo }) : null,
  ].filter(Boolean);
  if (!bits.length && !item.notes) return null;
  return (
    <p className="mt-0.5 text-[12px] leading-snug text-[var(--shapeiro-ink-muted)]">
      {bits.length > 0 && <span className="font-medium text-[var(--shapeiro-ink-soft)]">{bits.join(' · ')}</span>}
      {bits.length > 0 && item.notes && ' — '}
      {item.notes}
    </p>
  );
}

/** A ficha como o aluno leva na mão: cabeçalho de formulário, uma tabela por treino e quadrinhos para marcar as semanas. */
export function WorkoutSheet({ plan, gymName }: { plan: WorkoutPlan; gymName: string }) {
  const look = GOAL_LOOK[plan.goal];
  return (
    <article className="workout-sheet relative isolate overflow-hidden rounded-[24px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-5 py-6 sm:px-9 sm:py-8 print:rounded-none print:border-0 print:p-0"
      data-testid="workout-sheet">
      <span className="pointer-events-none absolute -bottom-10 -right-8 -z-10 print:hidden" style={{ color: look.ink, opacity: 0.12 }}>
        <GymArt name={look.art} size={190} strokeWidth={1.4} style={{ transform: 'rotate(-12deg)' }} />
      </span>

      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[var(--shapeiro-ink)] pb-4">
        <div className="flex items-center gap-3">
          <ShapeiroMark className="h-10 w-10 shrink-0 text-[var(--shapeiro-accent)]" />
          <div>
            <p className="font-display text-[18px] font-semibold leading-tight tracking-[-0.01em] text-[var(--shapeiro-ink)]">{gymName}</p>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--shapeiro-ink-muted)]">{plan.isTemplate ? s.templateEyebrow : s.eyebrow}</p>
          </div>
        </div>
        <div className="text-right">
          <p className="font-display text-[22px] font-semibold leading-tight tracking-[-0.01em] text-[var(--shapeiro-ink)]">{plan.name}</p>
          <span className="mt-1 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide" style={{ background: look.tint, color: look.ink }}>
            {copy.goal[plan.goal]} · {copy.level[plan.level]}
          </span>
        </div>
      </header>

      <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        <Field label={s.member} value={plan.memberName ?? s.noMember} wide />
        <Field label={s.startsOn} value={plan.startsOn ? brDate(plan.startsOn) : s.blank} />
        <Field label={s.endsOn} value={plan.endsOn ? brDate(plan.endsOn) : s.blank} />
        <Field label={s.coach} value={plan.createdByName ?? s.blank} wide />
        <Field label={s.split} value={plan.days.map((d) => d.label).join(' · ')} />
        <Field label={s.updated} value={isoToBrDate(plan.updatedAt)} />
      </div>

      {plan.notes && (
        <div className="mt-5 rounded-[14px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-4 py-3 print:bg-transparent">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--shapeiro-ink-muted)]">{s.notes}</p>
          <p className="mt-1 whitespace-pre-line text-[13.5px] text-[var(--shapeiro-ink-soft)]">{plan.notes}</p>
        </div>
      )}

      <div className="mt-7 flex flex-col gap-8">
        {plan.days.map((day, dayIndex) => {
          const tint = DAY_TINTS[dayIndex % DAY_TINTS.length]!;
          return (
            <section key={day.id} className="break-inside-avoid" data-testid={`workout-sheet-day-${day.label}`}>
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] font-display text-[22px] font-bold"
                  style={{ background: `var(--shapeiro-tint-${tint})`, color: `var(--shapeiro-tint-${tint}-ink)` }}>
                  {day.label}
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">
                    {fillTemplate(s.dayTitle, { label: day.label })}{day.name ? ` — ${day.name}` : ''}
                  </h3>
                  <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(s.exercises, { count: day.items.length })}</p>
                </div>
              </div>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[560px] table-fixed border-collapse text-[13.5px]">
                  <thead>
                    <tr className="border-y border-[var(--shapeiro-ink)] text-left text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--shapeiro-ink-muted)]">
                      <th className="w-10 py-2 pr-2 text-center">#</th>
                      <th className="py-2 pr-3">{s.columns.exercise}</th>
                      <th className="w-[72px] py-2 pr-2 text-center">{s.columns.sets}</th>
                      <th className="w-[104px] py-2 pr-2 text-center">{s.columns.reps}</th>
                      <th className="w-[84px] py-2 pr-2 text-center">{s.columns.load}</th>
                      <th className="w-[92px] py-2 pr-2 text-center">{s.columns.rest}</th>
                      <th className="hidden w-[168px] py-2 text-center md:table-cell print:table-cell">{s.columns.weeks}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {day.items.map((item, i) => (
                      <tr key={item.id} className="border-b border-dashed border-[var(--shapeiro-border-strong)] align-middle" data-testid="workout-sheet-item">
                        <td className="py-2.5 pr-2 text-center font-display text-[15px] font-semibold tabular-nums text-[var(--shapeiro-ink-muted)]">{i + 1}</td>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-3">
                            <ExerciseThumb exercise={item.exercise} size={44} />
                            <div className="min-w-0">
                              <p className="font-medium text-[var(--shapeiro-ink)]">{item.exercise.name}</p>
                              <ItemDetails item={item} />
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 pr-2 text-center font-display text-[16px] font-semibold tabular-nums">{item.sets}</td>
                        <td className="py-2.5 pr-2 text-center font-display text-[16px] font-semibold tabular-nums">{item.reps}</td>
                        <td className="py-2.5 pr-2 text-center tabular-nums">{kg(item.loadKg) ?? <span className="text-[var(--shapeiro-ink-muted)]">{s.blank}</span>}</td>
                        <td className="py-2.5 pr-2 text-center tabular-nums text-[var(--shapeiro-ink-soft)]">{restText(item.restSeconds) ?? s.blank}</td>
                        <td className="hidden py-2.5 md:table-cell print:table-cell">
                          <span className="flex justify-center gap-1" aria-hidden="true">
                            {Array.from({ length: WEEKS }, (_, w) => (
                              <span key={w} className="h-4 w-4 rounded-[4px] border border-[var(--shapeiro-border-strong)]" />
                            ))}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>

      <footer className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 print:grid-cols-2">
        {[s.coachSignature, s.memberSignature].map((label) => (
          <div key={label} className="flex flex-col gap-1.5">
            <span className="h-8 border-b border-[var(--shapeiro-ink)]" />
            <span className="text-[11px] text-[var(--shapeiro-ink-muted)]">{label}</span>
          </div>
        ))}
      </footer>
    </article>
  );
}
