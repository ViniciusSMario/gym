'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatClock, PERMISSIONS, WOD_TIMER_LEAD_MS, wodTimer } from '@shapeiro/contracts';
import type { WodDetail, WodTimerState } from '@shapeiro/contracts';
import { XIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { crossfitApi } from '../../lib/api-crossfit';
import { fillTemplate } from '../../lib/i18n-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { useSession } from '../session-provider';
import { CrossfitModuleOff, useCrossfitEnabled } from './crossfit-view';
import { wodSummary } from './wod-format';

const copy = ptBR.ops.crossfit.tv;

/** Cor do relógio por fase (tela escura fixa, para TV em ambiente claro ou escuro). */
const PHASE_COLOR: Record<WodTimerState['phase'] | 'ready', string> = {
  ready: '#f4f5f7', countdown: '#f5b83d', work: '#f4f5f7', rest: '#e76624', done: '#4c9cf0',
};

/** Bipe curto com Web Audio (sem arquivo de som). */
function useBeeper() {
  const ctx = useRef<AudioContext | null>(null);
  const unlock = useCallback(() => {
    if (!ctx.current && typeof window !== 'undefined' && 'AudioContext' in window) ctx.current = new AudioContext();
    void ctx.current?.resume();
  }, []);
  const beep = useCallback((frequency: number, ms: number) => {
    const ac = ctx.current;
    if (!ac) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'square';
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + ms / 1000);
    osc.connect(gain).connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + ms / 1000 + 0.02);
  }, []);
  return { unlock, beep };
}

function TvTimer({ wod }: { wod: WodDetail }) {
  const router = useRouter();
  const [before, setBefore] = useState(0);
  const [since, setSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [sound, setSound] = useState(true);
  const [scaled, setScaled] = useState(false);
  const { unlock, beep } = useBeeper();
  const last = useRef<{ key: string; sec: number | null }>({ key: '', sec: null });

  const started = since !== null || before > 0;
  const running = since !== null;
  const sinceStart = before + (since !== null ? now - since : 0);
  const state = started ? wodTimer(wod, sinceStart) : wodTimer(wod, WOD_TIMER_LEAD_MS);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [running]);

  // Bipes: 3-2-1 antes de cada troca, bipe longo ao começar trabalho/descanso e no fim
  useEffect(() => {
    if (!running) return;
    const key = `${state.phase}-${state.round ?? 0}`;
    const sec = state.countsDown && state.phase !== 'done' ? Math.ceil(state.displayMs / 1000) : null;
    if (key !== last.current.key) {
      if (last.current.key && sound) {
        if (state.phase === 'done') beep(520, 1100);
        else if (state.phase === 'rest') beep(440, 500);
        else if (state.phase === 'work') beep(880, 500);
      }
      last.current = { key, sec };
    } else if (sec !== null && sec !== last.current.sec) {
      if (sound && sec >= 1 && sec <= 3) beep(660, 140);
      last.current.sec = sec;
    }
    if (state.phase === 'done') { setBefore(sinceStart); setSince(null); }
  }, [running, state.phase, state.round, state.countsDown, state.displayMs, sinceStart, sound, beep]);

  const toggle = useCallback(() => {
    unlock();
    if (state.phase === 'done') return;
    if (since !== null) { setBefore((b) => b + Date.now() - since); setSince(null); } else { const t = Date.now(); setSince(t); setNow(t); }
  }, [since, state.phase, unlock]);
  const reset = useCallback(() => { setBefore(0); setSince(null); last.current = { key: '', sec: null }; }, []);
  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
      else if (e.key.toLowerCase() === 'r') reset();
      else if (e.key.toLowerCase() === 'f') fullscreen();
      else if (e.key.toLowerCase() === 'm') setSound((s) => !s);
      else if (e.key === 'Escape' && !document.fullscreenElement) router.push(`/admin/crossfit/${wod.id}`);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle, reset, fullscreen, router, wod.id]);

  const phaseKey = started ? state.phase : 'ready';
  const label = { ready: copy.ready, countdown: copy.countdown, work: copy.work, rest: copy.rest, done: copy.done }[phaseKey];
  const seconds = state.countsDown ? Math.ceil(state.displayMs / 1000) : Math.floor(state.displayMs / 1000);
  const progress = state.totalMs ? Math.min(1, state.elapsedMs / state.totalMs) : null;
  const text = scaled && wod.scaledDescription ? wod.scaledDescription : wod.description;
  const control = 'inline-flex h-12 items-center rounded-full px-6 text-[16px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

  return (
    <div className="fixed inset-0 z-[100] flex flex-col gap-6 overflow-auto bg-[#0b0d12] p-6 text-[#f4f5f7] lg:p-10" data-testid="wod-tv-screen">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-[clamp(24px,3.4vw,52px)] font-semibold leading-tight tracking-[-0.01em]">{wod.title}</h1>
          <p className="text-[clamp(14px,1.6vw,24px)] text-white/60">{wodSummary(wod)}</p>
        </div>
        <Link href={`/admin/crossfit/${wod.id}`} aria-label={copy.exit} className="grid h-11 w-11 place-items-center rounded-full bg-white/10 hover:bg-white/20">
          <XIcon size={20} />
        </Link>
      </header>

      <main className="grid flex-1 items-center gap-8 lg:grid-cols-[3fr_2fr]">
        <section className="flex flex-col items-center gap-3 text-center" aria-live="polite">
          <p className="text-[clamp(20px,3vw,44px)] font-semibold uppercase tracking-[0.08em]" style={{ color: PHASE_COLOR[phaseKey] }} data-testid="tv-phase">{label}</p>
          <p className="font-display font-semibold leading-none tabular-nums tracking-[-0.01em] text-[min(24vw,42vh)]" style={{ color: PHASE_COLOR[phaseKey] }}
            data-testid="tv-clock" role="timer">
            {formatClock(seconds)}
          </p>
          {state.totalRounds !== null && state.round !== null && (
            <p className="text-[clamp(18px,2.6vw,38px)] font-medium text-white/80" data-testid="tv-round">
              {fillTemplate(copy.round, { round: state.round, total: state.totalRounds })}
            </p>
          )}
          {state.countsDown && started && state.phase !== 'countdown' && wod.type !== 'AMRAP' && (
            <p className="text-[clamp(14px,1.6vw,22px)] text-white/50">{fillTemplate(copy.elapsed, { time: formatClock(Math.floor(state.elapsedMs / 1000)) })}</p>
          )}
          {progress !== null && (
            <div className="mt-2 h-2 w-full max-w-[720px] overflow-hidden rounded-full bg-white/10" aria-hidden>
              <div className="h-full rounded-full bg-white/70" style={{ width: `${progress * 100}%` }} />
            </div>
          )}
        </section>
        <section className="flex flex-col gap-3 rounded-[28px] bg-white/[0.06] p-6 lg:p-8">
          <p className="text-[clamp(13px,1.3vw,18px)] font-semibold uppercase tracking-[0.1em] text-white/50">{scaled && wod.scaledDescription ? ptBR.ops.crossfit.scaled : ptBR.ops.crossfit.rx}</p>
          <p className="whitespace-pre-line text-[clamp(18px,2.3vw,40px)] font-medium leading-snug" data-testid="tv-description">{text}</p>
        </section>
      </main>

      <footer className="flex flex-col items-center gap-3">
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={toggle} disabled={state.phase === 'done'} data-testid="tv-toggle"
            className={`${control} min-w-[180px] justify-center shadow-[0_6px_20px_rgba(231,102,36,0.35)] disabled:opacity-40 ${
              running ? 'bg-[#f4f5f7] text-[#0b0d12] hover:bg-white' : 'bg-[#e76624] text-white hover:bg-[#f0702c]'}`}>
            {running ? copy.pause : started ? copy.resume : copy.start}
          </button>
          <button type="button" onClick={reset} className={`${control} bg-white/10 hover:bg-white/20`} data-testid="tv-reset">{copy.reset}</button>
          <button type="button" onClick={fullscreen} className={`${control} bg-white/10 hover:bg-white/20`}>{copy.fullscreen}</button>
          <button type="button" onClick={() => setSound((s) => !s)} aria-pressed={sound} className={`${control} bg-white/10 hover:bg-white/20`}>
            {sound ? copy.soundOn : copy.soundOff}
          </button>
          {wod.scaledDescription && (
            <button type="button" onClick={() => setScaled((s) => !s)} className={`${control} bg-white/10 hover:bg-white/20`} data-testid="tv-scaled">
              {scaled ? copy.showRx : copy.showScaled}
            </button>
          )}
        </div>
        <p className="text-[13px] text-white/40">{copy.keys}</p>
      </footer>
    </div>
  );
}

export function WodTvView({ wodId }: { wodId: string }) {
  const { user } = useSession();
  const canRead = hasPermission(user, PERMISSIONS.WORKOUTS_READ);
  const enabled = useCrossfitEnabled();
  const loader = useCallback((signal?: AbortSignal) => crossfitApi.get(wodId, signal), [wodId]);
  const wod = useApiResource(loader, [wodId], canRead && enabled);
  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.WORKOUTS_READ} />;
  if (!enabled) return <CrossfitModuleOff />;
  if (wod.error) return <AdminErrorState error={wod.error} onRetry={wod.reload} />;
  if (!wod.data) return <AdminLoadingState />;
  return <TvTimer wod={wod.data} />;
}
