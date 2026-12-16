'use client';

import type { Assessment, EvolutionTone } from '@shapeiro/contracts';

export const num = (v: number, digits = 1) => v.toLocaleString('pt-BR', { maximumFractionDigits: digits });
export const signed = (v: number, digits = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v), digits)}`;
export const sectionTitle = 'font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]';

const TONE_TEXT: Record<EvolutionTone, string> = {
  good: 'text-[var(--shapeiro-positive)]',
  bad: 'text-[var(--shapeiro-accent)]',
  neutral: 'text-[var(--shapeiro-ink-muted)]',
};
const TONE_BG: Record<EvolutionTone, string> = {
  good: 'bg-[var(--shapeiro-positive-bg)] text-[var(--shapeiro-positive)]',
  bad: 'bg-[var(--shapeiro-accent-bg)] text-[var(--shapeiro-accent)]',
  neutral: 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]',
};

/** Variação com seta e cor pelo objetivo do aluno (verde a favor, laranja contra). */
export function Delta({ value, unit, tone, digits = 1, pill = false, testId }: {
  value: number; unit: string; tone: EvolutionTone; digits?: number; pill?: boolean; testId?: string;
}) {
  const same = Math.abs(value) < 10 ** -digits / 2;
  const text = same ? '=' : `${value > 0 ? '▲ ' : '▼ '}${signed(value, digits)}${unit ? ` ${unit}` : ''}`;
  return pill
    ? <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium tabular-nums ${TONE_BG[tone]}`} data-testid={testId} data-tone={tone}>{text}</span>
    : <span className={`whitespace-nowrap tabular-nums font-medium ${TONE_TEXT[tone]}`} data-testid={testId} data-tone={tone}>{text}</span>;
}

/** Linha mínima de tendência (sem eixo): só a forma da evolução e o ponto atual. */
export function Sparkline({ values, tone = 'neutral', label }: { values: Array<number | null>; tone?: EvolutionTone; label: string }) {
  const pts = values.map((v, i) => (v === null ? null : { i, v })).filter((p): p is { i: number; v: number } => p !== null);
  if (pts.length < 2) return null;
  const W = 120; const H = 34; const pad = 4;
  const min = Math.min(...pts.map((p) => p.v)); const max = Math.max(...pts.map((p) => p.v));
  const span = max - min || 1;
  const x = (i: number) => pad + ((W - pad * 2) * i) / Math.max(values.length - 1, 1);
  const y = (v: number) => H - pad - ((v - min) / span) * (H - pad * 2);
  const color = tone === 'good' ? 'var(--shapeiro-positive)' : tone === 'bad' ? 'var(--shapeiro-accent)' : 'var(--shapeiro-ink-soft)';
  const last = pts[pts.length - 1]!;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[34px] w-full max-w-[140px]" role="img" aria-label={label} preserveAspectRatio="none">
      <path d={`M ${pts.map((p) => `${x(p.i)},${y(p.v)}`).join(' L ')}`} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={x(last.i)} cy={y(last.v)} r={3.5} fill={color} stroke="var(--shapeiro-card)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Avatar({ name, size = 64 }: { name: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--shapeiro-accent-bg)] font-display font-semibold text-[var(--shapeiro-accent)]"
      style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {initials}
    </span>
  );
}

type Composition = { key: 'weight' | 'bodyFat' | 'leanMass' | 'fatMass'; unit: string; pick: (a: Assessment) => number | null };
export const COMPOSITION: Composition[] = [
  { key: 'weight', unit: 'kg', pick: (a) => a.weightKg },
  { key: 'bodyFat', unit: '%', pick: (a) => a.composition.bodyFatPercent },
  { key: 'leanMass', unit: 'kg', pick: (a) => a.composition.leanMassKg },
  { key: 'fatMass', unit: 'kg', pick: (a) => a.composition.fatMassKg },
];
/** Unidade da variação: ponto percentual para %, a própria unidade para o resto. */
export const deltaUnit = (unit: string) => (unit === '%' ? 'p.p.' : unit);
/** Valor com unidade, sem espaço antes de %. */
export const withUnit = (v: number, unit: string, digits = 1) => `${num(v, digits)}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`;

/** Primeiro e último valor medidos de uma série (pula avaliações sem aquela medida). */
export function firstLast<T>(list: T[], pick: (a: T) => number | null) {
  const vals = list.map(pick);
  const fi = vals.findIndex((v) => v !== null);
  const li = vals.length - 1 - [...vals].reverse().findIndex((v) => v !== null);
  if (fi < 0) return null;
  const prev = vals.slice(0, li).reverse().find((v) => v !== null) ?? null;
  return { first: vals[fi]!, last: vals[li]!, prev, values: vals, firstIndex: fi, lastIndex: li };
}
