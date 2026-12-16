'use client';

import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface UseModalFocusOptions {
  open: boolean;
  onClose: () => void;
  dialogRef: RefObject<HTMLElement | null>;
  /** Elemento que recebe o foco ao abrir quando nenhum campo interno usa autoFocus. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Impede fechar com Escape (ex.: durante envio). */
  closeOnEscape?: boolean;
}

/**
 * Comportamento modal acessível compartilhado por Drawer e ConfirmDialog:
 * trava rolagem do body, prende o foco (Tab/Shift+Tab), fecha com Escape e
 * devolve o foco ao gatilho quando o modal fecha.
 */
export function useModalFocus({
  open,
  onClose,
  dialogRef,
  initialFocusRef,
  closeOnEscape = true,
}: UseModalFocusOptions) {
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeOnEscapeRef = useRef(closeOnEscape);
  closeOnEscapeRef.current = closeOnEscape;

  // Captura o gatilho no render de abertura, antes de qualquer autoFocus interno
  // (e antes da segunda execução de efeitos do React StrictMode) mover o foco.
  if (open && !wasOpenRef.current && typeof document !== 'undefined') {
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }
  wasOpenRef.current = open;

  useLayoutEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Respeita um campo com autoFocus; caso contrário, leva o foco para dentro do modal.
    if (!dialogRef.current?.contains(document.activeElement)) {
      (initialFocusRef?.current ?? dialogRef.current)?.focus();
    }

    const getFocusableElements = () =>
      Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []).filter(
        (element) => element.getClientRects().length > 0 && element.tabIndex >= 0,
      );

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (closeOnEscapeRef.current) onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = getFocusableElements();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }

      const active = document.activeElement;
      const outside = !dialogRef.current?.contains(active);
      if (event.shiftKey && (active === first || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, dialogRef, initialFocusRef]);

  // Devolve o foco ao gatilho somente na transição aberto -> fechado
  // (não na limpeza intermediária do StrictMode, que tiraria o foco do autoFocus).
  useLayoutEffect(() => {
    if (open) return;
    const trigger = returnFocusRef.current;
    returnFocusRef.current = null;
    if (trigger?.isConnected) trigger.focus();
  }, [open]);

  // Se o componente for desmontado ainda aberto (ex.: troca de key após salvar),
  // também devolve o foco ao gatilho.
  useLayoutEffect(
    () => () => {
      const trigger = returnFocusRef.current;
      returnFocusRef.current = null;
      if (trigger?.isConnected) trigger.focus();
    },
    [],
  );
}
