'use client';

import { useState } from 'react';
import { brDate } from '../../lib/ops-format';

export interface ChartSeries {
  key: string;
  /** Nome curto (legenda e rótulo no fim da linha). */
  label: string;
  /** Prefixo do rótulo no fim da linha quando há mais de uma série (padrão: 1ª letra, ex. D/E). */
  short?: string;
  color: string;
  values: Array<number | null>;
}

const W = 360;
const H = 168;
const PAD = { top: 14, right: 64, bottom: 26, left: 36 };
const fmt = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

function niceTicks(min: number, max: number): number[] {
  const span = max - min || 1;
  const step = [0.5, 1, 2, 5, 10, 20, 50].find((s) => span / s <= 4) ?? 100;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; ; v += step) {
    ticks.push(Math.round(v * 10) / 10);
    if (v >= max - 1e-9) break;
  }
  if (ticks.length === 1) ticks.push(Math.round((start + step) * 10) / 10);
  return ticks;
}

/**
 * Evolução de uma medida por data de avaliação. Uma série (sem legenda) ou direito × esquerdo
 * (legenda + rótulo no fim de cada linha). Datas em espaçamento igual: o que importa é a sequência.
 */
export function EvolutionChart({ title, dates, series, unit }: { title: string; dates: string[]; series: ChartSeries[]; unit: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  if (dates.length === 0 || all.length === 0) return null;
  const ticks = niceTicks(Math.min(...all), Math.max(...all));
  const yMin = ticks[0]!;
  const yMax = ticks[ticks.length - 1]! === yMin ? yMin + 1 : ticks[ticks.length - 1]!;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (dates.length === 1 ? plotW / 2 : (plotW * i) / (dates.length - 1));
  const y = (v: number) => PAD.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
  const step = dates.length > 1 ? plotW / (dates.length - 1) : plotW;
  const labelEvery = Math.ceil(dates.length / 5);

  // Rótulos no fim das linhas, afastados para não colidir
  const ends = series.map((s) => {
    const last = [...s.values.keys()].reverse().find((i) => s.values[i] !== null);
    return last === undefined ? null : { s, i: last, v: s.values[last]!, y: y(s.values[last]!) };
  }).filter((e): e is NonNullable<typeof e> => e !== null).sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k += 1) if (ends[k]!.y - ends[k - 1]!.y < 13) ends[k]!.y = ends[k - 1]!.y + 13;

  return (
    <figure className="flex flex-col gap-2" data-testid="evolution-chart">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">
        <span>{title}</span>
        {series.length > 1 && (
          <span className="flex gap-3 text-[12px] font-normal text-[var(--shapeiro-ink-muted)]">
            {series.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />{s.label}
              </span>
            ))}
          </span>
        )}
      </figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={title} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right + 8} y1={y(t)} y2={y(t)} stroke="var(--shapeiro-border)" strokeWidth={1} />
              <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" fontSize={10} fill="var(--shapeiro-ink-muted)" className="tabular-nums">{fmt(t)}</text>
            </g>
          ))}
          {dates.map((d, i) => (i % labelEvery === 0 || i === dates.length - 1 ? (
            <text key={d + i} x={x(i)} y={H - 8} textAnchor="middle" fontSize={10} fill="var(--shapeiro-ink-muted)" className="tabular-nums">
              {brDate(d).slice(0, 5)}
            </text>
          ) : null))}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--shapeiro-ink-muted)" strokeWidth={1} strokeDasharray="3 3" />}
          {series.map((s) => {
            const d = s.values.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(' L ');
            return (
              <g key={s.key}>
                {d && <path d={`M ${d}`} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
                {s.values.map((v, i) => (v === null ? null : (
                  <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 5 : 4} fill={s.color} stroke="var(--shapeiro-card)" strokeWidth={2} />
                )))}
              </g>
            );
          })}
          {ends.map((e) => (
            <text key={e.s.key} x={x(e.i) + 9} y={e.y + 4} fontSize={11} fill="var(--shapeiro-ink)" className="tabular-nums">
              {series.length > 1 ? `${e.s.short ?? e.s.label.slice(0, 1)} ` : ''}{fmt(e.v)}
            </text>
          ))}
          {dates.map((d, i) => (
            <rect key={`hit-${i}`} x={x(i) - step / 2} y={0} width={step} height={H} fill="transparent" tabIndex={0}
              aria-label={`${brDate(d)}: ${series.map((s) => `${s.label} ${s.values[i] === null ? '—' : `${fmt(s.values[i]!)} ${unit}`}`).join(', ')}`}
              onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
          ))}
        </svg>
        {hover !== null && (
          <div role="status" className="pointer-events-none absolute top-0 rounded-[10px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-2.5 py-1.5 text-[12px] shadow-sm"
            style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${x(hover) > W / 2 ? '-105%' : '5%'})` }}>
            <p className="font-medium tabular-nums text-[var(--shapeiro-ink)]">{brDate(dates[hover]!)}</p>
            {series.map((s) => (
              <p key={s.key} className="flex items-center gap-1.5 tabular-nums text-[var(--shapeiro-ink-soft)]">
                <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                {series.length > 1 ? `${s.label}: ` : ''}{s.values[hover] === null ? '—' : `${fmt(s.values[hover]!)} ${unit}`}
              </p>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}
