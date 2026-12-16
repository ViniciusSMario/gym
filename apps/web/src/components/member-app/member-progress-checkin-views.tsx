'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowDownIcon, ArrowUpIcon, Button, InnerCard, TrophyIcon } from '@shapeiro/ui';
import { defaultMannequinLook, type MannequinLook, type MemberBody } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { plural } from '../../i18n/member-app.pt-BR';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate } from '../../lib/ops-format';
import { memberApi } from '../../lib/member-api';
import { useApiResource } from '../../lib/use-api-resource';
import { LookPicker } from '../mannequin/look-picker';
import { MannequinStudio } from '../mannequin/mannequin-studio';
import { FrequencyChart } from '../progress/frequency-chart';
import { deadlineText, goalTitle } from '../progress/member-progress-view';
import { QrCode } from '../qr-code';
import { MemberHeading } from './member-shell';
import { MemberError, MemberLoading } from './member-today-view';
import { useMemberSession } from './member-session';

const copy = ptBR.memberApp.progress;
const bodyCopy = ptBR.mannequin;

/** "Seu corpo": manequim com as avaliações do aluno e a aparência que ele escolhe (salva no perfil). */
function MemberBodySection({ body }: { body: MemberBody }) {
  const latest = body.entries.at(-1);
  const [look, setLook] = useState<MannequinLook>(body.look ?? defaultMannequinLook(latest?.sex ?? null));
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const change = (next: MannequinLook) => {
    setLook(next);
    setStatus('saving');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      memberApi.saveMannequinLook(next).then(() => setStatus('saved'), () => setStatus('error'));
    }, 500);
  };

  return (
    <section className="flex flex-col gap-2" data-testid="member-body">
      <MemberHeading>{bodyCopy.member.title}</MemberHeading>
      {!latest ? (
        <InnerCard><p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{bodyCopy.member.empty}</p></InnerCard>
      ) : (
        <>
          <MannequinStudio entries={body.entries} look={look} className="h-[480px]" />
          {body.entries.length === 1 && (
            <p className="px-1 text-[12px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(bodyCopy.member.single, { date: brDate(latest.assessedOn) })}</p>
          )}
          <InnerCard className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <h3 className="text-[14px] font-semibold text-[var(--shapeiro-ink)]">{bodyCopy.look.title}</h3>
                <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{bodyCopy.look.hint}</p>
              </div>
              <span className="text-[12px] text-[var(--shapeiro-ink-muted)]" aria-live="polite" data-testid="look-status">
                {status === 'saved' ? bodyCopy.look.saved : status === 'error' ? ptBR.memberApp.offline : ''}
              </span>
            </div>
            <LookPicker look={look} onChange={change} />
          </InnerCard>
        </>
      )}
    </section>
  );
}
const num = (v: number, digits = 1) => v.toLocaleString('pt-BR', { maximumFractionDigits: digits });

function BodyStat({ label, value, previous, unit, testId }: { label: string; value: number | null; previous: number | null; unit: string; testId?: string }) {
  const delta = value !== null && previous !== null ? Math.round((value - previous) * 10) / 10 : null;
  return (
    <div className="flex flex-col gap-0.5 rounded-[12px] bg-[var(--shapeiro-field)] p-3" data-testid={testId}>
      <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{label}</span>
      <span className="font-display text-[20px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{value === null ? '—' : `${num(value)}${unit}`}</span>
      {delta !== null && delta !== 0 && (
        <span className="inline-flex items-center gap-0.5 text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">
          {delta > 0 ? <ArrowUpIcon size={12} /> : <ArrowDownIcon size={12} />}{num(Math.abs(delta))}{unit}
        </span>
      )}
    </div>
  );
}

export function MemberProgressView() {
  const loader = useCallback((signal?: AbortSignal) => memberApi.progress(signal), []);
  const resource = useApiResource(loader, [], true);
  if (resource.error) return <MemberError message={resource.error.message} onRetry={resource.reload} />;
  const data = resource.data;
  if (!data) return <MemberLoading />;
  const { progress, assessment: a, previousAssessment: prev } = data;
  const goals = progress.goals.filter((g) => g.status === 'ACTIVE');
  const records = progress.records.filter((r) => r.bestLoadKg !== null).slice(0, 6);

  return (
    <>
      <h1 className="px-1 font-display text-[24px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.title}</h1>

      <MemberBodySection body={data.body} />

      <section className="flex flex-col gap-2">
        <MemberHeading>{copy.frequency}</MemberHeading>
        <InnerCard className="flex flex-col gap-3">
          <p className="text-[13px] tabular-nums text-[var(--shapeiro-ink-muted)]" data-testid="member-progress-frequency">
            <span className="font-medium text-[var(--shapeiro-ink)]">
              {fillTemplate(copy.last30, { count: progress.frequency.sessionsLast30, noun: plural(progress.frequency.sessionsLast30, 'treino', 'treinos') })}
            </span>
            {progress.frequency.averagePerWeek > 0 && ` · ${fillTemplate(copy.average, { avg: num(progress.frequency.averagePerWeek) })}`}
            {progress.frequency.weeksOnTarget
              ? ` · ${fillTemplate(copy.streak, { count: progress.frequency.weeksOnTarget, noun: plural(progress.frequency.weeksOnTarget, 'semana', 'semanas') })}` : ''}
          </p>
          <FrequencyChart weeks={progress.frequency.weeks} target={progress.profile.weeklyTarget} />
        </InnerCard>
      </section>

      <section className="flex flex-col gap-2">
        <MemberHeading>{copy.goals}</MemberHeading>
        <InnerCard className="flex flex-col gap-3">
          {goals.length === 0 ? <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noGoals}</p> : goals.map((g) => (
            <div key={g.id} className="flex flex-col gap-1.5" data-testid="member-goal">
              <div className="flex justify-between gap-3 text-[14px]">
                <span className="font-medium text-[var(--shapeiro-ink)]">{goalTitle(g)}</span>
                {g.progressPercent !== null && <span className="tabular-nums text-[var(--shapeiro-ink-muted)]">{g.progressPercent}%</span>}
              </div>
              {g.progressPercent !== null && (
                <div className="h-2 overflow-hidden rounded-full bg-[var(--shapeiro-track)]" aria-hidden="true">
                  <div className="h-full rounded-full bg-[var(--shapeiro-positive)]" style={{ width: `${Math.min(100, Math.max(0, g.progressPercent))}%` }} />
                </div>
              )}
              <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{deadlineText(g)}</span>
            </div>
          ))}
        </InnerCard>
      </section>

      <section className="flex flex-col gap-2">
        <MemberHeading>{copy.body}{a ? ` · ${brDate(a.assessedOn)}` : ''}</MemberHeading>
        <InnerCard className="flex flex-col gap-2">
          {!a ? <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noAssessment}</p> : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <BodyStat label={copy.weight} value={a.weightKg} previous={prev?.weightKg ?? null} unit=" kg" testId="member-body-weight" />
                <BodyStat label={copy.fat} value={a.bodyFatPercent} previous={prev?.bodyFatPercent ?? null} unit="%" />
                <BodyStat label={copy.lean} value={a.leanMassKg} previous={prev?.leanMassKg ?? null} unit=" kg" />
                <BodyStat label={copy.bmi} value={a.bmi} previous={prev?.bmi ?? null} unit="" />
              </div>
              {prev && <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.vsPrevious, { date: brDate(prev.assessedOn) })}</p>}
            </>
          )}
        </InnerCard>
      </section>

      <section className="flex flex-col gap-2">
        <MemberHeading>{copy.records}</MemberHeading>
        <InnerCard className="p-0">
          {records.length === 0 ? <p className="p-4 text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noRecords}</p> : (
            <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]">
              {records.map((r) => (
                <li key={r.exerciseId} className="flex items-center justify-between gap-3 px-4 py-3" data-testid="member-record">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-[var(--shapeiro-ink)]">{r.exerciseName}</p>
                    {r.best1RmKg !== null && <p className="text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">{copy.estimated}: {num(r.best1RmKg)} kg</p>}
                  </div>
                  <span className="shrink-0 text-right font-display text-[16px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">
                    {num(r.bestLoadKg!)} kg<span className="block text-[11px] font-normal text-[var(--shapeiro-ink-muted)]">× {r.bestLoadReps}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </InnerCard>
      </section>

      {data.wods && (data.wods.benchmarks.length > 0 || data.wods.recent.length > 0) && (
        <section className="flex flex-col gap-2">
          <MemberHeading>{data.wods.benchmarks.length ? copy.benchmarks : copy.recentWods}</MemberHeading>
          <InnerCard className="p-0">
            <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]">
              {data.wods.benchmarks.length ? data.wods.benchmarks.map((b) => (
                <li key={b.name} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="text-[14px] font-medium text-[var(--shapeiro-ink)]">{b.name} <span className="text-[12px] font-normal text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.times, { count: b.times })}</span></span>
                  <span className="font-display text-[16px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{b.best}</span>
                </li>
              )) : data.wods.recent.slice(0, 5).map((w) => (
                <li key={w.wodId}>
                  <Link href={`/app/wod/${w.wodId}`} className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className="min-w-0 truncate text-[14px] font-medium text-[var(--shapeiro-ink)]">{w.title} <span className="text-[12px] font-normal text-[var(--shapeiro-ink-muted)]">{brDate(w.date)}</span></span>
                    <span className="inline-flex items-center gap-1.5 font-display text-[16px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">
                      {w.isPr && <TrophyIcon size={14} className="text-[var(--shapeiro-positive)]" />}{w.score}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </InnerCard>
        </section>
      )}
    </>
  );
}

/** QR de check-in: vale 60 s e se renova sozinho alguns segundos antes de vencer. */
export function MemberCheckinView() {
  const c = ptBR.memberApp.checkin;
  const { profile } = useMemberSession();
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const loading = useRef(false);
  const load = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    setError(null);
    try {
      const res = await memberApi.checkinCode();
      setCode({ code: res.code, expiresAt: new Date(res.expiresAt).getTime() });
    } catch (err) {
      setError(err instanceof Error ? err.message : ptBR.errors.genericDescription);
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const left = code ? Math.max(0, Math.ceil((code.expiresAt - now) / 1000)) : 0;
  useEffect(() => { if (code && left <= 5) void load(); }, [code, left, load]);

  if (error) return <MemberError message={error} onRetry={() => void load()} />;
  return (
    <div className="flex flex-col items-center gap-5 pt-4 text-center">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[24px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{profile?.fullName}</h1>
        <p className="text-[14px] text-[var(--shapeiro-ink-muted)]">{c.subtitle}</p>
      </div>
      {code ? <QrCode value={code.code} label={c.alt} size={260} testId="member-checkin-qr" /> : <div className="h-[260px] w-[260px] animate-pulse rounded-[12px] bg-[var(--shapeiro-field)]" />}
      <p className="text-[13px] tabular-nums text-[var(--shapeiro-ink-muted)]" aria-live="off">{code ? fillTemplate(c.expires, { seconds: left }) : ptBR.memberApp.loading}</p>
      <Button variant="secondary" onClick={() => void load()}>{c.refresh}</Button>
    </div>
  );
}
