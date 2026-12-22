'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { BodyRegion, MannequinEntry, MannequinLook } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { lerpShape, type Body, type FitResult } from '../../lib/mannequin/core';
import { fitCached, loadBody } from '../../lib/mannequin/load';
import type { MannequinMode, MannequinTag, MannequinView } from './body-model';

const BodyModel = dynamic(() => import('./body-model').then((m) => m.BodyModel), { ssr: false });

const copy = ptBR.mannequin;
const num = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const shortDate = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y!.slice(2)}`; };
const TIMELINE = 64;

/** Carrega o corpo uma vez; `null` enquanto carrega, `false` se falhou. */
export function useMannequinBody(): Body | null | false {
  const [body, setBody] = useState<Body | null | false>(null);
  useEffect(() => {
    let alive = true;
    loadBody().then((b) => { if (alive) setBody(b); }, () => { if (alive) setBody(false); });
    return () => { alive = false; };
  }, []);
  return body;
}

function Segmented<T extends string>({ label, kind, options, value, onChange, names }: {
  label: string; kind: 'mode' | 'view'; options: readonly T[]; value: T; onChange: (v: T) => void; names: Record<T, string>;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)]/90 p-1 backdrop-blur">
      {options.map((o) => (
        <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)} data-testid={`mannequin-${kind}-${o}`}
          className={`h-8 rounded-full px-3 text-[12px] font-medium transition-colors ${value === o ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
          {names[o]}
        </button>
      ))}
    </div>
  );
}

const stats = (e: MannequinEntry) => (e.weightKg === null ? '' : e.bodyFatPercent === null
  ? fillTemplate(copy.statsNoFat, { weight: num(e.weightKg) })
  : fillTemplate(copy.stats, { weight: num(e.weightKg), fat: num(e.bodyFatPercent) }));

/**
 * Manequim com as avaliações do aluno: compara uma avaliação com outra (lado a lado, sobreposto
 * ou pelo mapa do que mudou) e anima a evolução pela linha do tempo.
 */
export function MannequinStudio({ entries, look, beforeIndex = 0, selected = null, onSelect, tapeLabel, className = 'h-[520px] sm:h-[600px]' }: {
  entries: MannequinEntry[];
  look: MannequinLook;
  beforeIndex?: number;
  selected?: BodyRegion | null;
  onSelect?: (region: BodyRegion) => void;
  tapeLabel?: string | null;
  className?: string;
}) {
  const body = useMannequinBody();
  const last = entries.length - 1;
  const canCompare = entries.length >= 2 && beforeIndex < last;
  const [mode, setMode] = useState<MannequinMode>(canCompare ? 'side' : 'single');
  const [view, setView] = useState<MannequinView>('front');
  const [time, setTime] = useState(last);
  const [playing, setPlaying] = useState(false);
  const [noWebgl, setNoWebgl] = useState(false);
  const onUnavailable = useCallback(() => setNoWebgl(true), []);
  const frame = useRef(0);
  // os botões podem quebrar em duas linhas no celular: o desenho começa abaixo deles
  const controlsRef = useRef<HTMLDivElement>(null);
  const [controlsH, setControlsH] = useState(44);
  useEffect(() => {
    const el = controlsRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setControlsH(Math.round(el.offsetHeight)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => { setTime(last); }, [last]);
  useEffect(() => { if (!canCompare) setMode('single'); }, [canCompare]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const fit = useCallback((i: number): FitResult | null => (body && entries[i] ? fitCached(body, entries[i]) : null), [body, entries]);
  const effectiveMode: MannequinMode = canCompare ? mode : 'single';
  const lo = Math.floor(time), hi = Math.min(last, Math.ceil(time)), frac = time - lo;
  const afterShape = useMemo(() => {
    const a = fit(lo), b = fit(hi);
    if (!a || !b) return null;
    return frac < 1e-3 || lo === hi ? a.shape : lerpShape(a.shape, b.shape, frac);
  }, [fit, lo, hi, frac]);
  const beforeShape = useMemo(() => (effectiveMode === 'single' ? null : fit(beforeIndex)?.shape ?? null), [fit, beforeIndex, effectiveMode]);
  const nearest = Math.round(time);
  const between = Math.abs(time - nearest) > 0.02;
  const precision = useMemo(() => {
    const r = fit(nearest)?.report;
    const errs = r ? Object.values(r).map((x) => Math.abs(x.got - x.target)) : [];
    return errs.length ? Math.max(...errs) : null;
  }, [fit, nearest]);

  const play = () => {
    if (playing || !canCompare) return;
    setPlaying(true);
    const start = performance.now(), from = beforeIndex, span = last - from;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / (1100 * span));
      const eased = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      setTime(from + eased * span);
      if (k < 1) frame.current = requestAnimationFrame(step);
      else { setTime(last); setPlaying(false); }
    };
    frame.current = requestAnimationFrame(step);
  };

  const A = entries[beforeIndex], B = entries[nearest];
  const tags: MannequinTag[] = !A || !B ? [] : effectiveMode === 'side'
    ? [{ title: fillTemplate(copy.before, { date: shortDate(A.assessedOn) }), detail: stats(A) },
      between ? { title: copy.between, detail: '…' } : { title: fillTemplate(copy.after, { date: shortDate(B.assessedOn) }), detail: stats(B) }]
    : effectiveMode === 'ghost' ? [{ title: fillTemplate(copy.ghostTitle, { after: shortDate(B.assessedOn), before: shortDate(A.assessedOn) }), detail: copy.ghostHint }]
      : effectiveMode === 'heat' ? [{ title: fillTemplate(copy.heatTitle, { before: shortDate(A.assessedOn), after: shortDate(B.assessedOn) }), detail: copy.heatHint }]
        : [{ title: shortDate(B.assessedOn), detail: stats(B) }];

  return (
    <div className="flex flex-col gap-2">
      <div className={`relative overflow-hidden rounded-[var(--shapeiro-radius-card)] bg-[radial-gradient(120%_90%_at_50%_10%,var(--shapeiro-card)_0%,var(--shapeiro-field)_100%)] ${className}`}>
        {noWebgl || body === false ? (
          <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-[13px] text-[var(--shapeiro-ink-muted)]">{body === false ? copy.failed : copy.noWebgl}</p>
        ) : body && afterShape ? (
          <BodyModel body={body} after={afterShape} before={beforeShape} mode={effectiveMode} view={view} look={look} selected={selected}
            showTape={!playing} tapeLabel={tapeLabel} tags={tags} label={copy.label} topInset={controlsH + 12 + 52} bottomInset={canCompare ? 64 : 0}
            onSelect={onSelect} onUnavailable={onUnavailable} />
        ) : (
          <div className="absolute inset-0 flex animate-pulse items-center justify-center text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.loading}</div>
        )}

        <div ref={controlsRef} className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap justify-between gap-2 [&>*]:pointer-events-auto">
          {canCompare ? <Segmented label={copy.modeLabel} kind="mode" options={['side', 'ghost', 'heat'] as const} value={effectiveMode === 'single' ? 'side' : effectiveMode} onChange={setMode} names={copy.mode} /> : <span />}
          <Segmented label={copy.viewLabel} kind="view" options={['front', 'side', 'back'] as const} value={view} onChange={setView} names={copy.view} />
        </div>

        {effectiveMode === 'heat' && (
          <div className="absolute inset-x-3 bottom-[84px] rounded-[12px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)]/90 px-3 py-2 text-[12px] sm:left-auto sm:w-[220px]" data-testid="mannequin-legend">
            <div className="text-[var(--shapeiro-ink)]">{copy.legendTitle}</div>
            <div className="my-1.5 h-2 rounded-full bg-[linear-gradient(90deg,#1f78b4,#ddd7cd,#e4572e)]" />
            <div className="flex justify-between gap-3 text-[var(--shapeiro-ink-muted)]"><span>{copy.legendLess}</span><span>{copy.legendMore}</span></div>
          </div>
        )}

        {canCompare && (
          <div className="absolute inset-x-3 bottom-3 grid grid-cols-[auto_1fr] items-center gap-x-3 rounded-[16px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)]/90 px-3 py-2 backdrop-blur">
            <button type="button" onClick={play} aria-label={copy.play} disabled={playing} data-testid="mannequin-play"
              className="row-span-2 grid size-9 place-items-center rounded-full bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)] disabled:opacity-60">
              <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" fill="currentColor" /></svg>
            </button>
            <input type="range" min={0} max={last * TIMELINE} step={1} value={Math.round(time * TIMELINE)} aria-label={copy.timeline}
              onChange={(e) => setTime(Number(e.target.value) / TIMELINE)} className="w-full accent-[var(--shapeiro-brand-primary)]" data-testid="mannequin-timeline" />
            <div className="flex justify-between text-[11.5px] tabular-nums text-[var(--shapeiro-ink-muted)]">
              {entries.map((e, i) => {
                return (
                  <button key={e.assessedOn + i} type="button" onClick={() => setTime(i)}
                    className={i === nearest && !between ? 'font-semibold text-[var(--shapeiro-ink)]' : 'hover:text-[var(--shapeiro-ink)]'}>
                    {shortDate(e.assessedOn)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {precision !== null && (
        <p className="text-[11.5px] text-[var(--shapeiro-ink-muted)]" data-testid="mannequin-precision">
          {fillTemplate(copy.precision, { value: num(precision) })}
        </p>
      )}
    </div>
  );
}
