import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../cn';

export type SurfaceVariant = 'tray' | 'card' | 'focus';

export interface SurfaceCardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: SurfaceVariant;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<SurfaceVariant, string> = {
  tray: 'rounded-[var(--shapeiro-radius-tray)] bg-[var(--shapeiro-tray)] p-4 sm:p-6',
  card: 'rounded-[var(--shapeiro-radius-card)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-5 shadow-[var(--shapeiro-shadow-card)]',
  focus:
    'rounded-[var(--shapeiro-radius-card)] bg-gradient-to-br from-[var(--shapeiro-focus-start)] to-[var(--shapeiro-focus-end)] p-6 text-[var(--shapeiro-focus-ink)]',
};

export function SurfaceCard({
  variant = 'card',
  className,
  children,
  ...props
}: SurfaceCardProps) {
  return (
    <div className={cn(VARIANT_CLASSES[variant], className)} {...props}>
      {children}
    </div>
  );
}
