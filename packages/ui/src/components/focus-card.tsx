import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../cn';
import { CardArt, machineFor, type MachineName } from '../machine-art';

export interface FocusCardProps extends HTMLAttributes<HTMLDivElement> {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  icon?: ReactNode;
  action?: ReactNode;
  /** Objeto de academia desenhado no canto; sem escolher, sai um pelo título. `false` tira. */
  art?: MachineName | false;
  children?: ReactNode;
}

/**
 * Único cartão escuro de foco por tela (assinatura visual Rito).
 */
export function FocusCard({
  eyebrow,
  title,
  subtitle,
  icon,
  action,
  art,
  className,
  children,
  ...props
}: FocusCardProps) {
  const hasHeader = Boolean(eyebrow || title || subtitle || icon || action);
  const drawing = art === false ? null : art ?? machineFor(`${eyebrow ?? ''}${title ?? ''}`);

  return (
    <div
      className={cn(
        'relative isolate flex min-w-0 flex-col justify-between gap-5 overflow-hidden rounded-[var(--shapeiro-radius-card)] bg-gradient-to-br from-[var(--shapeiro-focus-start)] to-[var(--shapeiro-focus-end)] p-6 text-[var(--shapeiro-focus-ink)]',
        className,
      )}
      {...props}
    >
      {drawing && <CardArt name={drawing} width={190} lineOpacity={0.3} />}
      {hasHeader && (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            {icon && (
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-focus-chip)] text-[var(--shapeiro-focus-ink)]">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              {eyebrow && (
                <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[var(--shapeiro-focus-muted)]">
                  {eyebrow}
                </p>
              )}
              {title && (
                <h2 className="mt-1 font-display text-[23px] font-semibold leading-tight tracking-[-0.01em] text-[var(--shapeiro-focus-ink)]">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="mt-1.5 max-w-xl text-[14px] leading-relaxed text-[var(--shapeiro-focus-muted)]">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </div>
      )}
      {children}
    </div>
  );
}
