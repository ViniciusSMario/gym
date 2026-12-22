import type { ReactNode } from 'react';
import { cn } from '../cn';
import { CardArt, SlashMark, type MachineName } from '../machine-art';

/**
 * Tons dos cartões (ADR-018): uma família só, na cor da marca.
 * - `dark`: o destaque da tela (um por tela). No tema escuro ele inverte para papel claro.
 * - `brand`: o número principal ao lado do destaque.
 * - `rose`: só para dinheiro ou prazo atrasado.
 * - `sand`: neutro. `plain`: branco com borda.
 */
export type StatTint = 'dark' | 'brand' | 'rose' | 'sand' | 'plain';

export const TINT_SURFACE: Record<StatTint, string> = {
  dark: 'bg-[var(--shapeiro-tint-dark)] text-[var(--shapeiro-tint-dark-ink)]',
  brand: 'bg-[var(--shapeiro-tint-brand)] text-[var(--shapeiro-ink)]',
  rose: 'bg-[var(--shapeiro-tint-rose)] text-[var(--shapeiro-ink)]',
  sand: 'bg-[var(--shapeiro-tint-sand)] text-[var(--shapeiro-ink)]',
  plain: 'bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)] border border-[var(--shapeiro-border)]',
};
/** Texto de apoio legível em cima de cada tom. */
export const TINT_SOFT: Record<StatTint, string> = {
  dark: 'text-[var(--shapeiro-tint-dark-muted)]',
  brand: 'text-[var(--shapeiro-tint-brand-ink)]',
  rose: 'text-[var(--shapeiro-tint-rose-ink)]',
  sand: 'text-[var(--shapeiro-tint-sand-ink)]',
  plain: 'text-[var(--shapeiro-ink-muted)]',
};

/** Número grande dos cartões: condensada, forte e com algarismos de mesma largura. */
export const STAT_NUMBER = '[font-family:var(--shapeiro-font-numeric)] font-bold leading-[0.92] tracking-[-0.01em] tabular-nums';

/** Valor comprido ("R$ 10.943,10") encolhe até caber no cartão. Cada caractere desta fonte ocupa uns 0,42 do tamanho dela. */
const numberSize = (value: ReactNode) => {
  const base = 'clamp(30px, 3.6vw, 52px)';
  return typeof value === 'string' && value.length > 6 ? `min(${base}, ${(100 / (value.length * 0.42)).toFixed(2)}cqw)` : base;
};

export interface StatTileProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tint?: StatTint;
  /** Aparelho desenhado no canto de baixo. */
  art?: MachineName;
  /** Vira botão de filtro: o cartão marcado ganha contorno. */
  onClick?: () => void;
  active?: boolean;
  className?: string;
  testId?: string;
}

/**
 * Cartão de número: rótulo e a assinatura "//" em cima, número grande em fonte condensada,
 * uma linha de apoio e um aparelho em traço fino no canto.
 */
export function StatTile({ label, value, hint, tint = 'plain', art, onClick, active, className, testId }: StatTileProps) {
  const body = (
    <>
      {art && <CardArt name={art} width={108} lineOpacity={tint === 'dark' ? 0.45 : 0.32} className="-bottom-4 -right-3 origin-bottom-right scale-[0.72] sm:scale-100" />}
      <span className="flex items-start justify-between gap-3">
        <span className="text-[13px] font-semibold leading-tight tracking-[-0.01em] sm:text-[14px]">{label}</span>
        <SlashMark />
      </span>
      <span className="block pt-2 [container-type:inline-size] sm:pt-3">
        <span className={cn(STAT_NUMBER, 'block')} style={{ fontSize: numberSize(value) }}>{value}</span>
      </span>
      <span className={cn('min-h-[18px] text-[12px] leading-snug sm:max-w-[70%] sm:text-[12.5px]', TINT_SOFT[tint])}>{hint}</span>
    </>
  );
  const base = cn('relative isolate flex min-h-[148px] min-w-0 flex-col gap-1.5 overflow-hidden rounded-[22px] p-4 sm:min-h-[168px] sm:p-5 text-left', TINT_SURFACE[tint],
    active && 'ring-2 ring-[var(--shapeiro-ink)] ring-offset-2 ring-offset-[var(--shapeiro-paper)]', className);
  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={active} className={cn(base, 'transition-[filter] hover:brightness-[0.97]')} data-testid={testId}>{body}</button>
  ) : (
    <div className={base} data-testid={testId}>{body}</div>
  );
}
