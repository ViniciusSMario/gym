'use client';

import { MoonIcon, SunIcon } from '@shapeiro/ui';
import { ptBR } from '../i18n';
import { useTheme } from './theme-provider';

export function ThemeSwitch() {
  const { isDark, toggleTheme } = useTheme();

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={ptBR.theme.switchLabel}
      data-testid="theme-switch"
      onClick={toggleTheme}
      className="relative inline-flex h-9 w-[72px] shrink-0 items-center rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-switch-bg)] p-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--shapeiro-brand-primary)]"
    >
      <span
        aria-hidden="true"
        className="absolute left-1 top-1 h-7 w-[30px] rounded-full bg-[var(--shapeiro-switch-thumb)] transition-transform duration-200"
        style={{ transform: isDark ? 'translateX(32px)' : 'translateX(0px)' }}
      />
      <span
        className="relative z-10 grid flex-1 place-items-center transition-colors duration-150"
        style={{
          color: isDark ? 'var(--shapeiro-switch-inactive)' : 'var(--shapeiro-switch-icon)',
        }}
      >
        <SunIcon size={14} />
      </span>
      <span
        className="relative z-10 grid flex-1 place-items-center transition-colors duration-150"
        style={{
          color: isDark ? 'var(--shapeiro-switch-icon)' : 'var(--shapeiro-switch-inactive)',
        }}
      >
        <MoonIcon size={14} />
      </span>
    </button>
  );
}
