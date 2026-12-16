import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../cn';
import { CardArt, type MachineName } from '../machine-art';

export interface BandCardProps extends HTMLAttributes<HTMLElement> {
  title?: string;
  subtitle?: string;
  icon?: ReactNode;
  action?: ReactNode;
  /** Objeto de academia desenhado, apagado, no canto da bandeja. */
  art?: MachineName;
  children: ReactNode;
}

/**
 * Bandeja agrupadora (superfície intermediária Rito, raio 28px).
 */
export function BandCard({
  title,
  subtitle,
  icon,
  action,
  art,
  className,
  children,
  ...props
}: BandCardProps) {
  const hasHeader = Boolean(title || subtitle || icon || action);

  return (
    <section
      className={cn(
        'flex min-w-0 flex-col gap-4 rounded-[var(--shapeiro-radius-tray)] bg-[var(--shapeiro-tray)] p-4 sm:p-5',
        art && 'relative isolate overflow-hidden',
        className,
      )}
      {...props}
    >
      {art && <CardArt name={art} width={168} lineOpacity={0.16} className="-bottom-3 -right-3 text-[var(--shapeiro-ink)] opacity-80" />}
      {hasHeader && (
        <header className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {icon && (
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)] shadow-[0_1px_0_var(--shapeiro-border)]">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              {title && (
                <h2 className="truncate font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="mt-0.5 text-[13px] text-[var(--shapeiro-ink-muted)]">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
