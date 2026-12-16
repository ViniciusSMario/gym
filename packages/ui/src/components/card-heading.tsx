import type { ReactNode } from 'react';
import { cn } from '../cn';

export interface CardHeadingProps {
  title: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  /** h2 por padrão; h3 dentro de seções que já têm título. */
  as?: 'h2' | 'h3';
  className?: string;
}

/** Título de cartão com o ícone num círculo à esquerda e uma ação opcional à direita. */
export function CardHeading({ title, hint, icon, action, as: Tag = 'h2', className }: CardHeadingProps) {
  return (
    <div className={cn('flex items-start justify-between gap-3', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {icon && (
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]">{icon}</span>
        )}
        <div className="min-w-0 pt-px">
          <Tag className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{title}</Tag>
          {hint && <p className="mt-0.5 text-[12px] text-[var(--shapeiro-ink-muted)]">{hint}</p>}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}
