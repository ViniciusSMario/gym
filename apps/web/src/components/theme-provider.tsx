'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { brandColorVars } from '../lib/brand';

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'shapeiro.theme';

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
  applyBrandPrimary: (hexColor: string | null | undefined) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyDocumentTheme(next: ThemeMode, suppressTransitions: boolean) {
  const root = document.documentElement;

  if (suppressTransitions) {
    root.classList.add('sem-transicao');
  }

  if (next === 'dark') {
    root.classList.add('tema-escuro', 'dark');
    root.setAttribute('data-theme', 'dark');
  } else {
    root.classList.remove('tema-escuro', 'dark');
    root.setAttribute('data-theme', 'light');
  }

  if (suppressTransitions) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.classList.remove('sem-transicao');
      });
    });
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>('light');

  useEffect(() => {
    // O script inline do layout já aplicou o tema antes da primeira pintura;
    // aqui apenas sincroniza o estado React com o atributo do documento.
    const fromDocument = document.documentElement.dataset.theme;
    let initial: ThemeMode = fromDocument === 'dark' ? 'dark' : 'light';
    if (fromDocument !== 'dark' && fromDocument !== 'light') {
      try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (stored === 'dark' || stored === 'light') {
          initial = stored;
        } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
          initial = 'dark';
        }
      } catch {
        initial = 'light';
      }
      applyDocumentTheme(initial, true);
    }

    setThemeState(initial);
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    applyDocumentTheme(next, true);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignora erro de armazenamento privado
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  const applyBrandPrimary = useCallback((hexColor: string | null | undefined) => {
    const root = document.documentElement;
    const vars = brandColorVars(hexColor ?? null);
    for (const key of ['--shapeiro-brand-primary', '--shapeiro-on-brand']) {
      if (vars[key]) root.style.setProperty(key, vars[key]);
      else root.style.removeProperty(key);
    }
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isDark: theme === 'dark',
      setTheme,
      toggleTheme,
      applyBrandPrimary,
    }),
    [theme, setTheme, toggleTheme, applyBrandPrimary],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme deve ser usado dentro de ThemeProvider');
  }
  return ctx;
}
