'use client';

import { useRef } from 'react';
import type { ReactNode } from 'react';
import { useModalFocus } from '../hooks/use-modal-focus';
import { XIcon } from '../icons';

export interface DrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  closeLabel?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Gaveta lateral para formulários recolhidos por padrão (padrão Rito).
 */
export function Drawer({
  open,
  title,
  subtitle,
  closeLabel = 'Fechar painel',
  onClose,
  footer,
  children,
}: DrawerProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  useModalFocus({ open, onClose, dialogRef, initialFocusRef: closeButtonRef });

  if (!open) return null;

  return (
    <div
      className="shapeiro-anim-fade fixed inset-0 z-50 flex justify-end bg-[var(--shapeiro-overlay)]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      ref={dialogRef}
      tabIndex={-1}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="shapeiro-anim-drawer flex h-full w-full max-w-[520px] flex-col border-l border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)] shadow-[var(--shapeiro-shadow-menu)]">
        <header className="flex items-start justify-between gap-4 border-b border-[var(--shapeiro-border)] px-6 py-5">
          <div className="min-w-0">
            <h2 className="font-display text-[21px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-1 text-[13px] text-[var(--shapeiro-ink-muted)]">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            ref={closeButtonRef}
            onClick={onClose}
            aria-label={closeLabel}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink)] transition-[background-color,color] duration-150 hover:bg-[var(--shapeiro-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--shapeiro-brand-primary)]"
          >
            <XIcon size={16} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {footer && (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--shapeiro-border)] px-6 py-4">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
