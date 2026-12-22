import type { CSSProperties } from 'react';
import { cn } from '../cn';
import { STAT_NUMBER } from './stat-tile';

/**
 * Gráficos com cara de academia (ADR-019). A forma muda, a leitura não:
 * - `PlateBars`: barras em pé como a torre de placas de um crossover. Cada placa vale uma fração
 *   do maior valor; o valor exato aparece em cima da barra destacada e ao passar o mouse.
 * - `BarbellBar`: barra deitada como uma barra de supino, com anilhas nas pontas e o recartilhado.
 * - `PlateGauge`: medidor de 0 a 100% numa anilha, com o progresso em volta.
 */

const FILL_SOFT = 'color-mix(in srgb, var(--shapeiro-brand-primary) 28%, var(--shapeiro-card))';

export interface PlateBarsProps {
  values: number[];
  labels: string[];
  /** Barra em cor cheia, com o valor em cima (hoje, mês atual). */
  highlight?: number;
  format?: (v: number) => string;
  height?: number;
  ariaLabel: string;
  testId?: string;
}

export function PlateBars({ values, labels, highlight, format = (v) => String(v), height = 120, ariaLabel, testId }: PlateBarsProps) {
  const max = Math.max(1, ...values);
  const plate = height >= 150 ? 17 : height >= 110 ? 14 : height >= 80 ? 10 : 8;
  const gap = plate >= 14 ? 4 : 2;
  const slots = Math.max(3, Math.floor((height - 20) / (plate + gap)));
  // trilhos do crossover só quando as colunas têm folga
  const rails = values.length <= 12;
  return (
    <div role="img" aria-label={ariaLabel} className="flex w-full items-end gap-1.5" style={{ height: height + 22 }} data-testid={testId}>
      {values.map((v, i) => {
        const n = v === 0 ? 0 : Math.max(1, Math.round((v / max) * slots));
        const on = i === highlight;
        return (
          <div key={i} className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
            <div className="relative flex w-full max-w-[60px] flex-col items-stretch justify-end" style={{ height, gap }}>
              {rails && (
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 rounded-full"
                  style={{ background: 'color-mix(in srgb, currentColor 9%, transparent)' }} />
              )}
              <span className={`pointer-events-none relative mb-0.5 self-center whitespace-nowrap text-[11.5px] font-semibold tabular-nums transition-opacity ${on ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                {format(v)}
              </span>
              {n === 0 ? (
                <span aria-hidden="true" className="relative rounded-[5px] border border-dashed" style={{ height: plate, borderColor: 'color-mix(in srgb, currentColor 22%, transparent)' }} />
              ) : Array.from({ length: n }, (_, k) => (
                <span key={k} aria-hidden="true" className="relative grid place-items-center rounded-[6px] transition-colors"
                  style={{ height: plate, background: on ? 'var(--shapeiro-brand-primary)' : FILL_SOFT, boxShadow: 'inset 0 -2px 0 rgba(0,0,0,0.10)' }}>
                  {/* furo do pino seletor */}
                  <span className="rounded-full" style={{ width: plate >= 14 ? 5 : plate >= 10 ? 4 : 3, height: plate >= 14 ? 5 : plate >= 10 ? 4 : 3, background: on ? 'rgba(255,255,255,0.75)' : 'var(--shapeiro-card)' }} />
                </span>
              ))}
            </div>
            <span className={`text-[11px] tabular-nums ${on ? 'font-semibold' : 'opacity-60'}`}>{labels[i]}</span>
          </div>
        );
      })}
    </div>
  );
}

export interface BarbellBarProps {
  /** 0–100. */
  percent: number;
  /** Cor do trecho carregado (padrão: marca). */
  color?: string;
  size?: 'sm' | 'md';
  className?: string;
  testId?: string;
}

const KNURL: CSSProperties = {
  backgroundImage: 'repeating-linear-gradient(90deg, currentColor 0 1px, transparent 1px 6px)',
};

/** Barra de supino: anilhas nas pontas, aço recartilhado e o trecho carregado na cor da marca. */
export function BarbellBar({ percent, color = 'var(--shapeiro-brand-primary)', size = 'md', className, testId }: BarbellBarProps) {
  const p = Math.max(0, Math.min(100, percent));
  const md = size === 'md';
  const sleeve = <span aria-hidden="true" className={cn('shrink-0 rounded-[3px] bg-[var(--shapeiro-ink)]', md ? 'h-[22px] w-[7px]' : 'h-[16px] w-[5px]')} />;
  const collar = <span aria-hidden="true" className={cn('shrink-0 rounded-[2px] bg-[var(--shapeiro-ink)] opacity-60', md ? 'h-[14px] w-[4px]' : 'h-[10px] w-[3px]')} />;
  return (
    <span className={cn('flex min-w-0 flex-1 items-center gap-[2px]', className)} data-testid={testId}>
      {sleeve}{collar}
      <span className={cn('relative min-w-0 flex-1 overflow-hidden rounded-[2px]', md ? 'h-[10px]' : 'h-[7px]')}
        style={{ background: 'color-mix(in srgb, var(--shapeiro-ink) 10%, transparent)' }}>
        <span className="absolute inset-y-0 left-0 transition-[width] duration-700" style={{ width: `${p}%`, background: color }} />
        <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[45%] text-[var(--shapeiro-ink)] opacity-[0.16]" style={KNURL} />
      </span>
      {collar}{sleeve}
    </span>
  );
}

export interface PlateGaugeProps {
  percent: number;
  label: string;
  testId?: string;
}

/** Anilha com o progresso em volta e o número no meio. */
export function PlateGauge({ percent, label, testId }: PlateGaugeProps) {
  const p = Math.max(0, Math.min(100, percent));
  const r = 86;
  const c = 2 * Math.PI * r;
  // pegadas da anilha (rasgos à esquerda e à direita)
  const slot = (from: number, to: number) => {
    const a = (d: number) => [100 + 50 * Math.cos((d * Math.PI) / 180), 100 + 50 * Math.sin((d * Math.PI) / 180)] as const;
    const [x1, y1] = a(from);
    const [x2, y2] = a(to);
    return `M${x1.toFixed(1)} ${y1.toFixed(1)}A50 50 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };
  return (
    <div className="relative mx-auto w-full max-w-[190px]" data-testid={testId}>
      <svg viewBox="0 0 200 200" className="w-full" role="img" aria-label={label}>
        <circle cx="100" cy="100" r={r} fill="none" stroke="var(--shapeiro-track, var(--shapeiro-field))" strokeWidth="14" />
        <circle cx="100" cy="100" r={r} fill="none" stroke="var(--shapeiro-brand-primary)" strokeWidth="14" strokeLinecap="round"
          strokeDasharray={`${(p / 100) * c} ${c}`} transform="rotate(-90 100 100)" className="transition-[stroke-dasharray] duration-700" />
        <circle cx="100" cy="100" r="72" fill="var(--shapeiro-field)" />
        <circle cx="100" cy="100" r="64" fill="none" stroke="var(--shapeiro-border-strong)" strokeWidth="1.5" />
        <path d={`${slot(150, 210)}${slot(-30, 30)}`} fill="none" stroke="var(--shapeiro-card)" strokeWidth="11" strokeLinecap="round" />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span className={cn(STAT_NUMBER, 'text-[44px] text-[var(--shapeiro-ink)]')}>{p}<span className="text-[22px]">%</span></span>
      </div>
    </div>
  );
}
