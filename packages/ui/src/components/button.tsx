import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../cn';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'accent'
  | 'ghost'
  | 'focus-light'
  | 'focus-ghost';

export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'border-transparent bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)] hover:bg-[var(--shapeiro-ink-soft)]',
  secondary:
    'border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)] hover:border-[var(--shapeiro-border-strong)] hover:bg-[var(--shapeiro-hover)]',
  accent:
    'border-transparent bg-[var(--shapeiro-brand-primary)] text-[var(--shapeiro-pure-white)] hover:opacity-90',
  ghost:
    'border-transparent bg-transparent text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)] hover:text-[var(--shapeiro-ink)]',
  'focus-light':
    'border-transparent bg-[var(--shapeiro-pure-white)] text-[var(--shapeiro-focus-start)] hover:opacity-90',
  'focus-ghost':
    'border-[var(--shapeiro-focus-border)] bg-[var(--shapeiro-focus-chip)] text-[var(--shapeiro-focus-ink)] hover:bg-[var(--shapeiro-focus-border)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[12px]',
  md: 'h-10 px-4 text-[13px]',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  disabled,
  leftIcon,
  rightIcon,
  type = 'button',
  className,
  children,
  ...props
}, ref) {
  const isDisabled = Boolean(disabled || loading);

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border font-medium transition-[background-color,border-color,color,opacity,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--shapeiro-brand-primary)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent shapeiro-anim-spin"
        />
      ) : (
        leftIcon
      )}
      <span>{children}</span>
      {!loading && rightIcon}
    </button>
  );
});
