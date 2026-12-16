'use client';

import { useRef } from 'react';
import type { ReactNode } from 'react';
import { useModalFocus } from '../hooks/use-modal-focus';
import { AlertCircleIcon } from '../icons';
import { Button } from './button';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** "danger" destaca a ação destrutiva com o acento coral. */
  tone?: 'danger' | 'default';
  loading?: boolean;
  /** Mensagem de erro real retornada pela API após tentar confirmar. */
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Diálogo de confirmação modal (alertdialog) usado antes de ações destrutivas.
 * O foco inicial fica em "Cancelar" para evitar confirmação acidental.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancelar',
  tone = 'default',
  loading = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useModalFocus({
    open,
    onClose: onCancel,
    dialogRef,
    initialFocusRef: cancelRef,
    closeOnEscape: !loading,
  });

  if (!open) return null;

  return (
    <div
      className="shapeiro-anim-fade fixed inset-0 z-[60] flex items-center justify-center bg-[var(--shapeiro-overlay)] px-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !loading) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="shapeiro-anim-pop w-full max-w-[440px] rounded-[var(--shapeiro-radius-card)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-6 text-[var(--shapeiro-ink)] shadow-[var(--shapeiro-shadow-menu)]"
      >
        <h2 className="font-display text-[19px] font-semibold tracking-[-0.01em]">{title}</h2>
        <div className="mt-2 text-[14px] leading-relaxed text-[var(--shapeiro-ink-soft)]">{description}</div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-accent-bg)] p-3.5 text-[13px] text-[var(--shapeiro-accent)]"
          >
            <AlertCircleIcon size={16} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button ref={cancelRef} variant="secondary" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={tone === 'danger' ? 'accent' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
