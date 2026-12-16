'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccessCommandView } from '@shapeiro/contracts';
import { turnstileApi } from '../../lib/api-crm';
import { apiErrorFeedback } from '../../lib/form-errors';

/** Manda uma ordem para a catraca e acompanha até ela responder. */
export function useTurnstileCommand(onDone?: () => void) {
  const [command, setCommand] = useState<AccessCommandView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const waiting = command !== null && (command.status === 'PENDING' || command.status === 'SENT');

  const run = useCallback(async (send: () => Promise<AccessCommandView>) => {
    setError(null);
    try { setCommand(await send()); } catch (err) { setCommand(null); setError(apiErrorFeedback(err).message); }
  }, []);
  const reset = useCallback(() => { setCommand(null); setError(null); }, []);

  useEffect(() => {
    if (!waiting || !command) return;
    const timer = window.setInterval(() => {
      turnstileApi.command(command.id).then((next) => {
        setCommand((now) => (now?.id === next.id ? next : now));
        if (next.status === 'DONE') doneRef.current?.();
      }).catch(() => undefined);
    }, 800);
    return () => window.clearInterval(timer);
  }, [waiting, command]);

  return { command, waiting, error, run, reset };
}
