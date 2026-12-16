'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BuildingIcon,
  MapPinIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SunIcon,
  XIcon,
} from '@shapeiro/ui';
import { ptBR } from '../i18n';
import type { AdminNavItem } from './admin-shell';
import { useTheme } from './theme-provider';

export interface CommandPaletteAction {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navItems: AdminNavItem[];
  onNavigate: (href: string) => void;
  onRefreshData: () => void;
}

export function CommandPalette({
  open,
  onClose,
  navItems,
  onNavigate,
  onRefreshData,
}: CommandPaletteProps) {
  const { toggleTheme } = useTheme();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }

    inputRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const items = useMemo<CommandPaletteAction[]>(() => {
    const list: CommandPaletteAction[] = navItems.map((item) => ({
      id: `nav-${item.id}`,
      group: ptBR.shell.navGroups[item.group],
      label: item.label,
      subtitle: item.description,
      onSelect: () => {
        onNavigate(item.href);
        onClose();
      },
    }));

    list.push(
      {
        id: 'action-theme',
        group: ptBR.shell.quickActions.section,
        label: ptBR.shell.quickActions.toggleTheme,
        onSelect: () => {
          toggleTheme();
          onClose();
        },
      },
      {
        id: 'action-refresh',
        group: ptBR.shell.quickActions.section,
        label: ptBR.shell.quickActions.refreshData,
        onSelect: () => {
          onRefreshData();
          onClose();
        },
      },
    );

    return list;
  }, [navItems, onNavigate, onRefreshData, toggleTheme, onClose]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(term) ||
        item.group.toLowerCase().includes(term) ||
        (item.subtitle?.toLowerCase().includes(term) ?? false),
    );
  }, [items, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--shapeiro-overlay)] px-4 pt-[10vh]"
      role="dialog"
      aria-modal="true"
      aria-label={ptBR.shell.searchButtonLabel}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[70vh] w-full max-w-[600px] flex-col overflow-hidden rounded-[var(--shapeiro-radius-tray)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] shadow-[var(--shapeiro-shadow-menu)]">
        <div className="flex items-center gap-3 border-b border-[var(--shapeiro-border)] px-5 py-4">
          <SearchIcon size={18} className="shrink-0 text-[var(--shapeiro-ink-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={ptBR.shell.searchPlaceholder}
            aria-label={ptBR.shell.searchPlaceholder}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--shapeiro-ink)] placeholder:text-[var(--shapeiro-ink-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={ptBR.common.close}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)] hover:text-[var(--shapeiro-ink)]"
          >
            <XIcon size={14} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-[14px] text-[var(--shapeiro-ink-muted)]">
              {ptBR.shell.searchEmpty}
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {filtered.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onSelect}
                  className="flex w-full items-center gap-3 rounded-[var(--shapeiro-radius-control)] px-3.5 py-3 text-left transition-[background-color,color] duration-150 hover:bg-[var(--shapeiro-hover)]"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]">
                    {item.id.startsWith('unit-') ? (
                      <MapPinIcon size={15} />
                    ) : item.id === 'action-new-unit' ? (
                      <PlusIcon size={15} />
                    ) : item.id === 'action-theme' ? (
                      <SunIcon size={15} />
                    ) : item.id === 'action-refresh' ? (
                      <RefreshIcon size={15} />
                    ) : (
                      <BuildingIcon size={15} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-[var(--shapeiro-ink)]">
                      {item.label}
                    </span>
                    {item.subtitle && (
                      <span className="block truncate text-[12px] text-[var(--shapeiro-ink-muted)]">
                        {item.subtitle}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 rounded-full bg-[var(--shapeiro-field)] px-2.5 py-1 text-[12px] text-[var(--shapeiro-ink-muted)]">
                    {item.group}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
