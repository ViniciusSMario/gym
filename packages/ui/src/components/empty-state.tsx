import type { ReactNode } from 'react';
import { cn } from '../cn';
import { InboxIcon } from '../icons';
import { GymArt, gymArtFor, type GymArtName } from '../gym-art';

export interface EmptyStateProps {
  title: string;
  description: string;
  icon?: ReactNode;
  /** Desenho de academia; sem escolher, sai um pelo título. `false` volta ao ícone. */
  art?: GymArtName | false;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  title,
  description,
  icon,
  art,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-[var(--shapeiro-radius-card)] border border-dashed border-[var(--shapeiro-border-strong)] bg-[var(--shapeiro-card)] px-6 py-10 text-center',
        className,
      )}
    >
      {art !== false ? (
        <GymArt name={art ?? gymArtFor(title)} size={92} strokeWidth={1.6} className="text-[var(--shapeiro-ink-muted)]" />
      ) : (
        <span className="grid h-12 w-12 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]">
          {icon ?? <InboxIcon size={20} />}
        </span>
      )}
      <h3 className="mt-4 font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">
        {title}
      </h3>
      <p className="mt-1.5 max-w-md text-[14px] leading-relaxed text-[var(--shapeiro-ink-muted)]">
        {description}
      </p>
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
