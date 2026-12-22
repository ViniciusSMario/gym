'use client';

import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../cn';

export interface SwitchProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Rótulo acessível quando não há texto visível associado. */
  label: string;
}

/**
 * Interruptor binário (role="switch") com tokens Rito, sem transição global.
 */
export function Switch({ checked, onCheckedChange, label, disabled, className, ...props }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-[background-color,border-color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--shapeiro-brand-primary)] disabled:cursor-not-allowed disabled:opacity-50',
        checked
          ? 'border-transparent bg-[var(--shapeiro-ink)]'
          : 'border-[var(--shapeiro-border-strong)] bg-[var(--shapeiro-switch-inactive)]',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute h-[18px] w-[18px] rounded-full shadow-[var(--shapeiro-shadow-card)] transition-transform duration-150',
          checked ? 'translate-x-[22px] bg-[var(--shapeiro-card)]' : 'translate-x-[2px] bg-[var(--shapeiro-switch-thumb)]',
        )}
      />
    </button>
  );
}
