import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../cn';
import { CardArt, type MachineName } from '../machine-art';

export interface InnerCardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: 'sm' | 'md' | 'none';
  /** Objeto de academia desenhado, apagado, no canto. */
  art?: MachineName;
  children: ReactNode;
}

const PADDING_CLASSES: Record<NonNullable<InnerCardProps['padding']>, string> = {
  none: 'p-0',
  sm: 'p-4',
  md: 'p-5',
};

/**
 * Cartão interno elevado (superfície branca/escura limpa Rito, raio 22px).
 */
export function InnerCard({
  padding = 'md',
  art,
  className,
  children,
  ...props
}: InnerCardProps) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-[var(--shapeiro-radius-card)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] shadow-[var(--shapeiro-shadow-card)]',
        PADDING_CLASSES[padding],
        art && 'relative isolate overflow-hidden',
        className,
      )}
      {...props}
    >
      {art && <CardArt name={art} width={128} lineOpacity={0.16} className="-bottom-3 -right-3 text-[var(--shapeiro-ink)] opacity-80" />}
      {children}
    </div>
  );
}
