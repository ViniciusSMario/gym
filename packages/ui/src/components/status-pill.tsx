import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../cn';

export type StatusTone = 'neutral' | 'positive' | 'warning' | 'urgent';

export interface StatusPillProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: StatusTone;
  showDot?: boolean;
  children: ReactNode;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]',
  positive: 'bg-[var(--shapeiro-positive-bg)] text-[var(--shapeiro-positive)]',
  warning: 'bg-[var(--shapeiro-warning-bg)] text-[var(--shapeiro-warning)]',
  urgent: 'bg-[var(--shapeiro-accent-bg)] text-[var(--shapeiro-accent)]',
};

export function StatusPill({
  tone = 'neutral',
  showDot = true,
  className,
  children,
  ...props
}: StatusPillProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium leading-none',
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      {showDot && (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-current"
        />
      )}
      {children}
    </span>
  );
}
