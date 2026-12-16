'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { Exercise, WorkoutItem, WorkoutPlan } from '@shapeiro/contracts';
import { Button, CheckIcon, InnerCard, Input, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { plural } from '../../i18n/member-app.pt-BR';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { memberApi } from '../../lib/member-api';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { ExerciseAnimation } from '../training/exercise-media';
import { dayTitle, MemberError, MemberLoading } from './member-today-view';

const copy = ptBR.memberApp.workout;

interface SetState { reps: string; load: string; done: boolean }
type Progress = Record<string, SetState>;

const keyOf = (itemId: string, n: number) => `${itemId}#${n}`;
const storageKey = (planId: string, dayId: string) => `shapeiro.member.workout.${planId}.${dayId}`;

export function restClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** "8-12" → "8"; "10" → "10"; "até a falha" → "". */
const defaultReps = (reps: string) => reps.match(/\d+/)?.[0] ?? '';
const fmtLoad = (kg: number | null) => (kg === null ? '' : String(kg).replace('.', ','));
const initialSet = (item: WorkoutItem): SetState => ({ reps: defaultReps(item.reps), load: fmtLoad(item.loadKg), done: false });
const parseLoad = (text: string): number | null | 'invalid' => {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 1000 || Math.abs(Math.round(n * 100) - n * 100) > 1e-6) return 'invalid';
  return n;
};

function beep() {
  try {
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [0, 0.25].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + offset + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + 0.2);
    });
    window.setTimeout(() => void ctx.close(), 800);
  } catch {
    // Sem áudio: a vibração e o aviso na tela bastam.
  }
}

/**
 * Cronômetro de descanso: conta a partir de um horário final (não de ticks), então continua
 * certo mesmo se o celular apagar a tela ou o navegador atrasar o intervalo.
 */
function RestTimer({ endsAt, total, nextName, onAdd, onClose }: {
  endsAt: number; total: number; nextName: string | null; onAdd: () => void; onClose: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  useEffect(() => {
    fired.current = false;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [endsAt]);
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const over = left === 0;
  useEffect(() => {
    if (!over || fired.current) return;
    fired.current = true;
    beep();
    navigator.vibrate?.([200, 100, 200]);
    const id = window.setTimeout(onClose, 4000);
    return () => window.clearTimeout(id);
  }, [over, onClose]);
  const pct = total > 0 ? Math.min(100, ((total - left) / total) * 100) : 100;

  return (
    <div role="timer" aria-live="polite" aria-label={copy.timer.title} data-testid="rest-timer"
      className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 mx-auto w-full max-w-md px-3 pb-2">
      <div className="overflow-hidden rounded-[20px] bg-[linear-gradient(135deg,var(--shapeiro-focus-start),var(--shapeiro-focus-end))] text-[var(--shapeiro-focus-ink)] shadow-[var(--shapeiro-shadow-menu)]">
        <div className="h-1 bg-white/15"><div className="h-full bg-white/80 transition-[width] duration-200 ease-linear" style={{ width: `${pct}%` }} /></div>
        <div className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--shapeiro-focus-muted)]">{copy.timer.title}</p>
            {over ? (
              <p className="font-display text-[20px] font-semibold" data-testid="rest-over">{copy.timer.over}</p>
            ) : (
              <p className="[font-family:var(--shapeiro-font-numeric)] text-[40px] font-bold leading-none tabular-nums" data-testid="rest-left">{restClock(left)}</p>
            )}
            {nextName && !over && <p className="mt-1 truncate text-[12px] text-[var(--shapeiro-focus-muted)]">{fillTemplate(copy.timer.next, { name: nextName })}</p>}
          </div>
          {!over && <Button variant="focus-ghost" size="sm" onClick={onAdd} data-testid="rest-plus">{copy.timer.plus}</Button>}
          <Button variant="focus-light" size="sm" onClick={onClose} data-testid="rest-skip">{copy.timer.skip}</Button>
        </div>
      </div>
    </div>
  );
}

function ItemCard({ item, exercise, progress, onChange, onToggle }: {
  item: WorkoutItem; exercise: Exercise | undefined; progress: Progress;
  onChange: (n: number, patch: Partial<SetState>) => void; onToggle: (n: number) => void;
}) {
  const [motion, setMotion] = useState(false);
  const doneCount = Array.from({ length: item.sets }, (_, i) => progress[keyOf(item.id, i + 1)]?.done).filter(Boolean).length;
  const meta = [fillTemplate(copy.target, { sets: item.sets, reps: item.reps }),
    item.restSeconds ? fillTemplate(copy.rest, { time: restClock(item.restSeconds) }) : null,
    item.method !== 'NORMAL' ? ptBR.ops.workouts.method[item.method] : null, item.tempo].filter(Boolean).join(' · ');
  const field = 'h-11 w-full rounded-[10px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-2 text-center text-[16px] tabular-nums text-[var(--shapeiro-ink)] outline-none focus:border-[var(--shapeiro-border-strong)] disabled:opacity-60';

  return (
    <InnerCard className="flex flex-col gap-3" data-testid="workout-item">
      <div className="flex items-start gap-3">
        {item.exercise.thumbUrl && !motion && (
          // eslint-disable-next-line @next/next/no-img-element -- miniatura do catálogo estático ou URL assinada
          <img src={item.exercise.thumbUrl} alt="" className="h-14 w-14 shrink-0 rounded-[10px] bg-white object-contain" loading="lazy" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-display text-[16px] font-semibold leading-snug text-[var(--shapeiro-ink)]">{item.exercise.name}</p>
          <p className="text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">{meta}</p>
          {item.notes && <p className="mt-1 text-[12px] text-[var(--shapeiro-ink-soft)]">{item.notes}</p>}
        </div>
        <span className="shrink-0 text-[12px] font-medium tabular-nums text-[var(--shapeiro-ink-muted)]">{doneCount}/{item.sets}</span>
      </div>
      {exercise && exercise.media.length > 0 && (
        <button type="button" onClick={() => setMotion((v) => !v)} className="self-start text-[13px] font-medium text-[var(--shapeiro-ink)] underline underline-offset-4">
          {motion ? copy.hideMotion : copy.showMotion}
        </button>
      )}
      {motion && exercise && <ExerciseAnimation exercise={exercise} variant="card" />}
      <div className="grid grid-cols-[56px_1fr_1fr_48px] items-center gap-2 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--shapeiro-ink-muted)]">
        <span />
        <span className="text-center">{copy.reps}</span>
        <span className="text-center">{copy.load}</span>
        <span />
        {Array.from({ length: item.sets }, (_, i) => {
          const n = i + 1;
          const s = progress[keyOf(item.id, n)] ?? initialSet(item);
          return (
            <div key={n} className="contents" data-testid="workout-set">
              <span className="text-[13px] normal-case tracking-normal text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.set, { n })}</span>
              <input className={field} inputMode="numeric" value={s.reps} disabled={s.done} aria-label={`${copy.reps} · ${fillTemplate(copy.set, { n })}`}
                onChange={(e) => onChange(n, { reps: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
              <input className={field} inputMode="decimal" value={s.load} disabled={s.done} aria-label={`${copy.load} · ${fillTemplate(copy.set, { n })}`}
                onChange={(e) => onChange(n, { load: e.target.value.replace(/[^\d.,]/g, '').slice(0, 7) })} />
              <button type="button" onClick={() => onToggle(n)} aria-pressed={s.done} data-testid="workout-set-done"
                aria-label={s.done ? fillTemplate(copy.undo, { n }) : fillTemplate(copy.markDone, { n })}
                className={`flex h-11 w-11 items-center justify-center justify-self-end rounded-full border transition-colors active:scale-95 ${s.done ? 'border-transparent bg-[var(--shapeiro-positive)] text-white' : 'border-[var(--shapeiro-border-strong)] text-[var(--shapeiro-ink-muted)]'}`}>
                <CheckIcon size={18} />
              </button>
            </div>
          );
        })}
      </div>
    </InnerCard>
  );
}

function freshProgress(plan: WorkoutPlan, dayId: string): Progress {
  const day = plan.days.find((d) => d.id === dayId);
  const out: Progress = {};
  for (const item of day?.items ?? []) {
    for (let n = 1; n <= item.sets; n++) out[keyOf(item.id, n)] = initialSet(item);
  }
  return out;
}

export function MemberWorkoutView({ initialDayId }: { initialDayId: string | null }) {
  const loader = useCallback((signal?: AbortSignal) => memberApi.today(signal), []);
  const today = useApiResource(loader, [], true);
  const [dayId, setDayId] = useState<string | null>(initialDayId);
  const [progress, setProgress] = useState<Progress>({});
  const [timer, setTimer] = useState<{ endsAt: number; total: number; nextName: string | null } | null>(null);
  const [effort, setEffort] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState<{ sets: number; day: string } | null>(null);

  const plan = today.data?.plan ?? null;
  const activeDayId = plan ? (plan.days.some((d) => d.id === dayId) ? dayId! : today.data?.suggestedDayId ?? plan.days[0]?.id ?? null) : null;
  const day = plan?.days.find((d) => d.id === activeDayId) ?? null;
  const exercises = useMemo(() => new Map((today.data?.exercises ?? []).map((e) => [e.id, e])), [today.data]);

  // Retoma o treino em andamento (recarregar a página não perde as séries marcadas)
  useEffect(() => {
    if (!plan || !activeDayId) return;
    const base = freshProgress(plan, activeDayId);
    try {
      const stored = window.sessionStorage.getItem(storageKey(plan.id, activeDayId));
      if (stored) {
        const parsed = JSON.parse(stored) as Progress;
        for (const k of Object.keys(base)) if (parsed[k]) base[k] = { ...base[k]!, ...parsed[k] };
      }
    } catch {
      // sessionStorage indisponível: começa do zero
    }
    setProgress(base);
  }, [plan, activeDayId]);

  useEffect(() => {
    if (!plan || !activeDayId || !Object.keys(progress).length) return;
    try { window.sessionStorage.setItem(storageKey(plan.id, activeDayId), JSON.stringify(progress)); } catch { /* sem armazenamento */ }
  }, [progress, plan, activeDayId]);

  const closeTimer = useCallback(() => setTimer(null), []);

  if (today.error) return <MemberError message={today.error.message} onRetry={today.reload} />;
  if (!today.data) return <MemberLoading />;
  if (!plan || !day) return <InnerCard className="text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.noPlan}</InnerCard>;

  if (saved) {
    return (
      <InnerCard className="flex flex-col items-center gap-3 py-10 text-center" data-testid="workout-saved">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--shapeiro-positive)] text-white"><CheckIcon size={26} /></span>
        <p className="font-display text-[22px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.savedTitle}</p>
        <p className="text-[14px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.savedText, { sets: saved.sets, day: saved.day, noun: plural(saved.sets, 'série', 'séries') })}</p>
        <Link href="/app" className="mt-2 text-[14px] font-medium text-[var(--shapeiro-ink)] underline underline-offset-4">{copy.backHome}</Link>
      </InnerCard>
    );
  }

  const doneSets = Object.entries(progress).filter(([, s]) => s.done);
  const update = (item: WorkoutItem, n: number, patch: Partial<SetState>) =>
    setProgress((p) => ({ ...p, [keyOf(item.id, n)]: { ...(p[keyOf(item.id, n)] ?? initialSet(item)), ...patch } }));

  const toggle = (item: WorkoutItem, n: number) => {
    const done = !(progress[keyOf(item.id, n)]?.done ?? false);
    update(item, n, { done });
    if (done && item.restSeconds) {
      const index = day.items.findIndex((i) => i.id === item.id);
      const next = n < item.sets ? item : day.items[index + 1] ?? null;
      setTimer({ endsAt: Date.now() + item.restSeconds * 1000, total: item.restSeconds, nextName: next?.exercise.name ?? null });
    }
  };

  const finish = async () => {
    setError(null);
    if (!doneSets.length) { setError(copy.noSets); return; }
    const sets = [];
    for (const [key, s] of doneSets) {
      const [itemId, n] = key.split('#') as [string, string];
      const load = parseLoad(s.load);
      if (load === 'invalid' || s.reps === '') {
        setError(load === 'invalid' ? copy.invalidLoad : copy.missingReps);
        return;
      }
      sets.push({ itemId, setNumber: Number(n), reps: Number(s.reps), loadKg: load });
    }
    setPending(true);
    try {
      await memberApi.logSession({ planId: plan.id, dayId: day.id, perceivedEffort: effort ? Number(effort) : null, notes: notes.trim() || null, sets });
      try { window.sessionStorage.removeItem(storageKey(plan.id, day.id)); } catch { /* sem armazenamento */ }
      setTimer(null);
      setSaved({ sets: sets.length, day: dayTitle(day) });
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <section className="flex flex-col gap-3 px-1">
        <h1 className="font-display text-[24px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]" data-testid="workout-title">{dayTitle(day)}</h1>
        {plan.days.length > 1 && (
          <div role="tablist" className="flex gap-1.5 overflow-x-auto">
            {plan.days.map((d) => (
              <button key={d.id} type="button" role="tab" aria-selected={d.id === day.id} onClick={() => { setDayId(d.id); setTimer(null); }}
                className={`h-9 min-w-11 shrink-0 rounded-full px-4 text-[14px] font-semibold transition-colors ${d.id === day.id ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-paper)]' : 'bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink-muted)] border border-[var(--shapeiro-border)]'}`}>
                {d.label}
              </button>
            ))}
          </div>
        )}
      </section>

      {day.items.map((item) => (
        <ItemCard key={item.id} item={item} exercise={exercises.get(item.exercise.id)} progress={progress}
          onChange={(n, patch) => update(item, n, patch)} onToggle={(n) => toggle(item, n)} />
      ))}

      <InnerCard className="flex flex-col gap-3">
        <Select label={copy.effort} value={effort} onChange={(e) => setEffort(e.target.value)} data-testid="workout-effort">
          <option value="">{copy.effortNone}</option>
          {Array.from({ length: 10 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
        </Select>
        <Input label={copy.notes} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
        {error && <FormAlert message={error} />}
        <Button variant="accent" className="h-12 w-full text-[15px]" loading={pending} onClick={() => void finish()} data-testid="workout-finish">
          {doneSets.length ? fillTemplate(copy.finishCount, { count: doneSets.length, noun: plural(doneSets.length, 'série', 'séries') }) : copy.finish}
        </Button>
      </InnerCard>

      {timer && <div aria-hidden="true" className="h-24" />}
      {timer && (
        <RestTimer endsAt={timer.endsAt} total={timer.total} nextName={timer.nextName} onClose={closeTimer}
          onAdd={() => setTimer((t) => (t ? { ...t, endsAt: Math.max(t.endsAt, Date.now()) + 15_000, total: t.total + 15 } : t))} />
      )}
    </>
  );
}
