import { useId } from 'react';
import type { InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes } from 'react';
import { cn } from '../cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** React 19: ref como prop comum, repassada ao <input>. */
  ref?: Ref<HTMLInputElement>;
  label?: string;
  hint?: string;
  error?: string;
  /** Conteúdo colado à direita dentro do campo (ex.: botão de ver a senha). */
  trailing?: ReactNode;
}

export function Input({
  label,
  hint,
  error,
  id,
  className,
  trailing,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]"
        >
          {label}
        </label>
      )}
      <div className="relative">
        <input
          id={inputId}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? errorId : hint ? hintId : undefined}
          className={cn(
            'h-10 w-full rounded-[var(--shapeiro-radius-control)] border bg-[var(--shapeiro-field)] px-3.5 text-[14px] text-[var(--shapeiro-ink)] placeholder:text-[var(--shapeiro-ink-muted)] transition-[border-color,background-color] duration-150 focus:border-[var(--shapeiro-ink)] focus:bg-[var(--shapeiro-card)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60',
            error
              ? 'border-[var(--shapeiro-accent)]'
              : 'border-[var(--shapeiro-border)] hover:border-[var(--shapeiro-border-strong)]',
            trailing ? 'pr-11' : undefined,
            className,
          )}
          {...props}
        />
        {trailing && (
          <div className="absolute inset-y-0 right-1 flex items-center">{trailing}</div>
        )}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-[12px] text-[var(--shapeiro-accent)]">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-[12px] text-[var(--shapeiro-ink-muted)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export function Select({
  label,
  hint,
  error,
  id,
  className,
  children,
  ...props
}: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const errorId = `${selectId}-error`;
  const hintId = `${selectId}-hint`;

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={selectId}
          className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]"
        >
          {label}
        </label>
      )}
      <select
        id={selectId}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? errorId : hint ? hintId : undefined}
        className={cn(
          'h-10 w-full appearance-none rounded-[var(--shapeiro-radius-control)] border bg-[var(--shapeiro-field)] px-3.5 text-[14px] text-[var(--shapeiro-ink)] transition-[border-color,background-color] duration-150 focus:border-[var(--shapeiro-ink)] focus:bg-[var(--shapeiro-card)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60',
          error
            ? 'border-[var(--shapeiro-accent)]'
            : 'border-[var(--shapeiro-border)] hover:border-[var(--shapeiro-border-strong)]',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      {error ? (
        <p id={errorId} role="alert" className="text-[12px] text-[var(--shapeiro-accent)]">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-[12px] text-[var(--shapeiro-ink-muted)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
