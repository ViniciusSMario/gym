'use client';

import { useEffect, useRef, useState } from 'react';
import type { MemberProgress } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate } from '../../lib/ops-format';

const copy = ptBR.ops.progress.frequency;
type Week = MemberProgress['frequency']['weeks'][number];

const H = 176;
const PAD = { top: 12, right: 8, bottom: 24, left: 24 };
const SERIES = [
  { key: 'sessions' as const, label: copy.sessions, color: 'var(--shapeiro-series-1)' },
  { key: 'checkIns' as const, label: copy.checkIns, color: 'var(--shapeiro-series-2)' },
];
const shortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Barra com o topo arredondado (4px) e a base reta na linha zero. */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Treinos registrados × entradas na academia, por semana (segunda a domingo). Duas séries lado a
 * lado com legenda; a meta semanal é uma linha tracejada discreta. Valores também em tabela.
 */
export function FrequencyChart({ weeks, target }: { weeks: Week[]; target: number | null }) {
  const [hover, setHover] = useState<number | null>(null);
  // Desenha na largura real (px), para o texto não crescer junto com o cartão
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(360);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setW(Math.max(280, Math.round(entry.contentRect.width))); });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const max = Math.max(1, target ?? 0, ...weeks.flatMap((w) => [w.sessions, w.checkIns]));
  const top = max <= 4 ? max : Math.ceil(max / 2) * 2;
  const ticks = top <= 4 ? Array.from({ length: top + 1 }, (_, i) => i) : [0, top / 2, top];
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / weeks.length;
  const barW = Math.max(3, Math.min(14, (slot - 8) / 2 - 1));
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const hovered = hover === null ? null : weeks[hover]!;
  const labelEvery = slot < 44 ? 2 : 1;

  return (
    <figure className="flex flex-col gap-2" data-testid="frequency-chart">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-[var(--shapeiro-ink)]">{copy.chartTitle}</span>
        <span className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--shapeiro-ink-muted)]">
          {SERIES.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: s.color }} />{s.label}
            </span>
          ))}
          {target && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="w-3 border-t-2 border-dashed border-[var(--shapeiro-ink-muted)]" />{copy.target}
            </span>
          )}
        </span>
      </figcaption>
      <div className="relative" ref={box}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block overflow-visible" role="img"
          aria-label={`${copy.chartTitle}. ${weeks.map((w) => `${fillTemplate(copy.weekOf, { date: brDate(w.weekStart) })}: ${w.sessions} ${copy.sessions.toLowerCase()}, ${w.checkIns} ${copy.checkIns.toLowerCase()}`).join('; ')}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--shapeiro-border)" strokeWidth={1} />
              <text x={PAD.left - 6} y={y(t) + 3.5} textAnchor="end" className="fill-[var(--shapeiro-ink-muted)] text-[10px] tabular-nums">{t}</text>
            </g>
          ))}
          {hover !== null && (
            <rect x={PAD.left + slot * hover + 1} y={PAD.top} width={slot - 2} height={innerH} rx={4} fill="var(--shapeiro-hover)" />
          )}
          {weeks.map((w, i) => {
            const cx = PAD.left + slot * i + slot / 2;
            return (
              <g key={w.weekStart}>
                {SERIES.map((s, si) => {
                  const v = w[s.key];
                  if (v === 0) return null;
                  const x = si === 0 ? cx - barW - 1 : cx + 1; // 2px de respiro entre as barras
                  return <path key={s.key} d={barPath(x, y(v), barW, y(0) - y(v))} fill={s.color} />;
                })}
                {i % labelEvery === (weeks.length - 1) % labelEvery && (
                  <text x={cx} y={H - 8} textAnchor="middle" className="fill-[var(--shapeiro-ink-muted)] text-[10px] tabular-nums">{shortDate(w.weekStart)}</text>
                )}
              </g>
            );
          })}
          {target && (
            <line x1={PAD.left} x2={W - PAD.right} y1={y(target)} y2={y(target)} stroke="var(--shapeiro-ink-muted)" strokeWidth={1.5} strokeDasharray="4 3" />
          )}
          {weeks.map((w, i) => (
            <rect key={`hit-${w.weekStart}`} x={PAD.left + slot * i} y={PAD.top} width={slot} height={innerH + PAD.bottom} fill="transparent"
              tabIndex={0} role="graphics-symbol" className="outline-none focus-visible:stroke-[var(--shapeiro-ink)]"
              aria-label={`${fillTemplate(copy.weekOf, { date: brDate(w.weekStart) })}: ${w.sessions} ${copy.sessions.toLowerCase()}, ${w.checkIns} ${copy.checkIns.toLowerCase()}`}
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
          ))}
        </svg>
        {hovered && hover !== null && (
          <div role="status" className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-[10px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-2.5 py-1.5 text-[12px] shadow-sm"
            style={{ left: `${((PAD.left + slot * hover + slot / 2) / W) * 100}%`, transform: `translateX(${hover > weeks.length / 2 ? '-100%' : '0'})` }}>
            <p className="font-medium text-[var(--shapeiro-ink)]">{fillTemplate(copy.weekOf, { date: brDate(hovered.weekStart) })}</p>
            {SERIES.map((s) => (
              <p key={s.key} className="flex items-center gap-1.5 tabular-nums text-[var(--shapeiro-ink-muted)]">
                <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: s.color }} />{s.label}: {hovered[s.key]}
              </p>
            ))}
          </div>
        )}
      </div>
      <details className="text-[12px] text-[var(--shapeiro-ink-muted)]">
        <summary className="cursor-pointer select-none">{copy.tableShow}</summary>
        <table className="mt-2 w-full tabular-nums">
          <thead><tr className="text-left"><th className="py-1 font-medium">{copy.weekOf.replace(' {date}', '')}</th><th className="font-medium">{copy.sessions}</th><th className="font-medium">{copy.checkIns}</th></tr></thead>
          <tbody>
            {[...weeks].reverse().map((w) => (
              <tr key={w.weekStart} className="border-t border-[var(--shapeiro-border)]"><td className="py-1">{brDate(w.weekStart)}</td><td>{w.sessions}</td><td>{w.checkIns}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
