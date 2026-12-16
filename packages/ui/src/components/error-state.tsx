import type { ReactNode } from 'react';
import { cn } from '../cn';
import { AlertCircleIcon, RefreshIcon } from '../icons';
import { Button } from './button';

export interface ErrorStateProps {
  title: string;
  description: string;
  code?: string;
  requestId?: string;
  retryLabel?: string;
  onRetry?: () => void;
  extraAction?: ReactNode;
  className?: string;
}

export function ErrorState({
  title,
  description,
  code,
  requestId,
  retryLabel = 'Tentar novamente',
  onRetry,
  extraAction,
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-start gap-4 rounded-[var(--shapeiro-radius-card)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-6 shadow-[var(--shapeiro-shadow-card)]',
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-accent-bg)] text-[var(--shapeiro-accent)]">
          <AlertCircleIcon size={18} />
        </span>
        <div className="min-w-0">
          <h3 className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">
            {title}
          </h3>
          <p className="mt-1 text-[14px] leading-relaxed text-[var(--shapeiro-ink-soft)]">
            {description}
          </p>
          {(code || requestId) && (
            <p className="mt-2 text-[12px] text-[var(--shapeiro-ink-muted)] tabular-nums">
              {code ? `Código: ${code}` : null}
              {code && requestId ? ' · ' : null}
              {requestId ? `Ref.: ${requestId}` : null}
            </p>
          )}
        </div>
      </div>

      {(onRetry || extraAction) && (
        <div className="flex flex-wrap items-center gap-2">
          {onRetry && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<RefreshIcon size={14} />}
              onClick={onRetry}
            >
              {retryLabel}
            </Button>
          )}
          {extraAction}
        </div>
      )}
    </div>
  );
}
