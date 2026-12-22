'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { WOD_DIVISIONS, type MemberWod, type WodDivision } from '@shapeiro/contracts';
import { Button, ChevronLeftIcon, InnerCard, Input, Switch } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { brDate, todayIn } from '../../lib/ops-format';
import { memberApi } from '../../lib/member-api';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { DivisionBadge, PrBadge } from '../crossfit/wod-detail-view';
import { addDaysIso, mondayOfIso, parseClock, weekdayOf, wodSummary } from '../crossfit/wod-format';
import { MemberHeading } from './member-shell';
import { MemberError, MemberLoading } from './member-today-view';
import { useMemberSession } from './member-session';

const copy = ptBR.memberApp.wod;
const labels = ptBR.ops.crossfit.result;

/** WODs da semana (segunda a domingo), hoje em destaque. */
export function MemberWodListView() {
  const { profile } = useMemberSession();
  const today = todayIn(profile?.academy.timezone);
  const from = mondayOfIso(today);
  const to = addDaysIso(from, 6);
  const loader = useCallback((signal?: AbortSignal) => memberApi.wods(from, to, signal), [from, to]);
  const list = useApiResource(loader, [from, to], true);

  if (list.error) return <MemberError message={list.error.message} onRetry={list.reload} />;
  if (!list.data) return <MemberLoading />;
  const items = [...list.data.items].sort((a, b) => (a.date === b.date ? 0 : a.date === today ? -1 : b.date === today ? 1 : a.date < b.date ? 1 : -1));

  return (
    <>
      <h1 className="px-1 font-display text-[24px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.title}</h1>
      {items.length === 0 ? (
        <InnerCard className="text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.empty}</InnerCard>
      ) : items.map((w) => (
        <Link key={w.id} href={`/app/wod/${w.id}`} data-testid="member-wod-item">
          <InnerCard className={`flex flex-col gap-1 ${w.date === today ? 'ring-2 ring-[var(--shapeiro-ink)]' : ''}`}>
            <p className="text-[12px] font-medium uppercase tracking-[0.06em] text-[var(--shapeiro-ink-muted)]">
              {w.date === today ? copy.today : `${weekdayOf(w.date)} · ${brDate(w.date)}`}
            </p>
            <p className="font-display text-[17px] font-semibold text-[var(--shapeiro-ink)]">{w.title}</p>
            <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{wodSummary(w)}{w.resultCount ? ` · ${fillTemplate(ptBR.ops.crossfit.results, { count: w.resultCount })}` : ''}</p>
          </InnerCard>
        </Link>
      ))}
    </>
  );
}

const clock = (seconds: number | null) => (seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '');
const int = (text: string) => (text.trim() ? Number(text.trim()) : null);
const decimal = (text: string) => (text.trim() ? Number(text.trim().replace(',', '.')) : null);

function ResultForm({ wod, onSaved }: { wod: MemberWod; onSaved: (w: MemberWod) => void }) {
  const mine = wod.results.find((r) => r.id === wod.myResultId) ?? null;
  const [division, setDivision] = useState<WodDivision>(mine?.division ?? 'RX');
  const [time, setTime] = useState(clock(mine?.timeSeconds ?? null));
  const [capped, setCapped] = useState(mine?.capped ?? false);
  const [rounds, setRounds] = useState(mine?.rounds?.toString() ?? '');
  const [reps, setReps] = useState(mine?.reps?.toString() ?? '');
  const [load, setLoad] = useState(mine?.loadKg?.toString().replace('.', ',') ?? '');
  const [notes, setNotes] = useState(mine?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const st = wod.scoreType;

  useEffect(() => { if (saved) { const id = window.setTimeout(() => setSaved(false), 3000); return () => window.clearTimeout(id); } }, [saved]);

  const submit = async () => {
    const timeSeconds = st === 'TIME' && !capped ? parseClock(time, 'min') : null;
    if (st === 'TIME' && !capped && (timeSeconds === null || Number.isNaN(timeSeconds))) {
      setErrors({ timeSeconds: copy.invalidTime }); setMessage(copy.invalidTime); return;
    }
    setBusy(true); setMessage(null); setErrors({}); setSaved(false);
    try {
      onSaved(await memberApi.saveWodResult(wod.id, {
        division, timeSeconds, capped: st === 'TIME' && capped,
        rounds: st === 'ROUNDS_REPS' ? int(rounds) : null,
        reps: st === 'REPS' || st === 'ROUNDS_REPS' || (st === 'TIME' && capped) ? int(reps) : null,
        loadKg: st === 'LOAD' ? decimal(load) : null, notes: notes.trim() || null,
      }));
      setSaved(true);
    } catch (error) {
      const feedback = apiErrorFeedback(error);
      setMessage(feedback.message); setErrors(feedback.fieldErrors);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }} data-testid="member-wod-form" noValidate>
      {message && <FormAlert message={message} />}
      <div className="inline-flex w-fit rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] p-1" role="radiogroup" aria-label={copy.division}>
        {WOD_DIVISIONS.map((d) => (
          <button key={d} type="button" role="radio" aria-checked={division === d} onClick={() => setDivision(d)}
            className={`h-9 rounded-full px-4 text-[13px] font-medium transition-colors ${division === d ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'text-[var(--shapeiro-ink)]'}`}>
            {ptBR.ops.crossfit.division[d]}
          </button>
        ))}
      </div>
      {st === 'TIME' && (
        <>
          {wod.timeCapSeconds !== null && <div className="flex items-center justify-between gap-3"><span className="text-[14px] text-[var(--shapeiro-ink)]">{copy.capped}</span><Switch label={copy.capped} checked={capped} onCheckedChange={setCapped} /></div>}
          {capped
            ? <Input label={labels.capReps} inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value)} error={errors.reps} />
            : <Input label={copy.time} placeholder={labels.timePlaceholder} inputMode="numeric" value={time} onChange={(e) => setTime(e.target.value)} error={errors.timeSeconds} data-testid="member-wod-time" />}
        </>
      )}
      {st === 'ROUNDS_REPS' && (
        <div className="grid grid-cols-2 gap-3">
          <Input label={copy.rounds} inputMode="numeric" value={rounds} onChange={(e) => setRounds(e.target.value)} error={errors.rounds} data-testid="member-wod-rounds" />
          <Input label={labels.extraReps} inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value)} error={errors.reps} />
        </div>
      )}
      {st === 'REPS' && <Input label={copy.reps} inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value)} error={errors.reps} data-testid="member-wod-reps" />}
      {st === 'LOAD' && <Input label={copy.load} inputMode="decimal" value={load} onChange={(e) => setLoad(e.target.value)} error={errors.loadKg} data-testid="member-wod-load" />}
      <Input label={copy.notes} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
      <Button type="submit" variant="accent" className="h-12 w-full text-[15px]" loading={busy} data-testid="member-wod-save">
        {saved ? copy.saved : mine ? copy.update : copy.submit}
      </Button>
    </form>
  );
}

export function MemberWodDetailView({ wodId }: { wodId: string }) {
  const { profile } = useMemberSession();
  const loader = useCallback((signal?: AbortSignal) => memberApi.wod(wodId, signal), [wodId]);
  const resource = useApiResource(loader, [wodId], true);
  const [wod, setWod] = useState<MemberWod | null>(null);
  useEffect(() => { if (resource.data) setWod(resource.data); }, [resource.data]);

  if (resource.error) return <MemberError message={resource.error.message} onRetry={resource.reload} />;
  if (!wod) return <MemberLoading />;
  const today = todayIn(profile?.academy.timezone);

  return (
    <>
      <Link href="/app/wod" className="inline-flex w-fit items-center gap-1 px-1 text-[13px] text-[var(--shapeiro-ink-muted)]"><ChevronLeftIcon size={15} />{copy.back}</Link>
      <section className="flex flex-col gap-1 px-1">
        <p className="text-[12px] font-medium uppercase tracking-[0.06em] text-[var(--shapeiro-ink-muted)]">
          {wod.date === today ? copy.today : `${weekdayOf(wod.date)} · ${brDate(wod.date)}`}{wod.benchmarkName ? ` · ${copy.benchmark}` : ''}
        </p>
        <h1 className="font-display text-[26px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]" data-testid="member-wod-title">{wod.title}</h1>
        <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{wodSummary(wod)}</p>
      </section>
      <InnerCard className="flex flex-col gap-3">
        <p className="whitespace-pre-line text-[15px] leading-relaxed text-[var(--shapeiro-ink)]">{wod.description}</p>
        {wod.scaledDescription && (
          <div className="border-t border-[var(--shapeiro-border)] pt-3">
            <p className="text-[12px] font-medium uppercase tracking-[0.06em] text-[var(--shapeiro-ink-muted)]">{copy.scaled}</p>
            <p className="mt-1 whitespace-pre-line text-[14px] leading-relaxed text-[var(--shapeiro-ink-soft)]">{wod.scaledDescription}</p>
          </div>
        )}
      </InnerCard>

      {wod.scoreType !== 'NONE' && (
        <section className="flex flex-col gap-2">
          <MemberHeading>{copy.myResult}</MemberHeading>
          <InnerCard>
            {wod.canSubmit ? <ResultForm wod={wod} onSaved={setWod} /> : <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.closed}</p>}
          </InnerCard>
        </section>
      )}

      {wod.scoreType !== 'NONE' && (
        <section className="flex flex-col gap-2">
          <MemberHeading>{copy.ranking}</MemberHeading>
          <InnerCard className="p-0">
            {wod.results.length === 0 ? (
              <p className="p-4 text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noResults}</p>
            ) : (
              <ol className="flex flex-col divide-y divide-[var(--shapeiro-border)]" data-testid="member-wod-ranking">
                {wod.results.map((r) => {
                  const me = r.id === wod.myResultId;
                  return (
                    <li key={r.id} className={`flex items-center gap-3 px-4 py-3 ${me ? 'bg-[var(--shapeiro-hover)]' : ''}`} data-testid="member-wod-rank">
                      <span className="w-6 text-right font-display text-[15px] font-semibold tabular-nums text-[var(--shapeiro-ink-muted)]">{r.rank ?? '—'}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium text-[var(--shapeiro-ink)]">{r.memberName}{me && <span className="text-[var(--shapeiro-ink-muted)]"> ({copy.you})</span>}</p>
                        <div className="mt-0.5 flex flex-wrap gap-1.5"><DivisionBadge division={r.division} />{r.isPr && <PrBadge />}</div>
                      </div>
                      <span className="font-display text-[16px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{r.score}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </InnerCard>
        </section>
      )}
    </>
  );
}
