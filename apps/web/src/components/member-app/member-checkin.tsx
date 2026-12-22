'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { MemberCheckInStatus } from '@shapeiro/contracts';
import { Button, CheckIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { memberApi } from '../../lib/member-api';
import { QrCode } from '../qr-code';
import { useMemberSession } from './member-session';
import { MemberError } from './member-today-view';

const copy = ptBR.memberApp.checkin;
const POLL_MS = 4000;

/**
 * Acompanha a entrada do aluno enquanto `active`: a recepção ou a catraca registra e o app percebe
 * sozinho. Só pergunta com a tela à vista; falha de rede é silenciosa e a próxima volta tenta de novo.
 */
export function useCheckInStatus(active: boolean): MemberCheckInStatus | null {
  const [status, setStatus] = useState<MemberCheckInStatus | null>(null);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let busy = false;
    const ask = () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      memberApi.checkInStatus(controller.signal)
        .then((next) => { if (!controller.signal.aborted) setStatus(next); }, () => undefined)
        .finally(() => { busy = false; });
    };
    ask();
    const id = window.setInterval(ask, POLL_MS);
    document.addEventListener('visibilitychange', ask);
    return () => { controller.abort(); window.clearInterval(id); document.removeEventListener('visibilitychange', ask); };
  }, [active]);
  return status;
}

export const checkInTime = (at: string, timeZone?: string) =>
  new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone });

/** QR de check-in: vale 60 s e se renova sozinho alguns segundos antes de vencer. */
export function CheckinQr({ size = 260 }: { size?: number }) {
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const loading = useRef(false);
  const load = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    setError(null);
    try {
      const res = await memberApi.checkinCode();
      setCode({ code: res.code, expiresAt: new Date(res.expiresAt).getTime() });
    } catch (err) {
      setError(err instanceof Error ? err.message : ptBR.errors.genericDescription);
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const left = code ? Math.max(0, Math.ceil((code.expiresAt - now) / 1000)) : 0;
  useEffect(() => { if (code && left <= 5) void load(); }, [code, left, load]);

  if (error) return <MemberError message={error} onRetry={() => void load()} />;
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      {code ? <QrCode value={code.code} label={copy.alt} size={size} testId="member-checkin-qr" />
        : <div className="animate-pulse rounded-[12px] bg-[var(--shapeiro-field)]" style={{ width: size, height: size }} />}
      <p className="text-[13px] tabular-nums text-[var(--shapeiro-ink-muted)]" aria-live="off">{code ? fillTemplate(copy.expires, { seconds: left }) : ptBR.memberApp.loading}</p>
      <Button variant="secondary" onClick={() => void load()}>{copy.refresh}</Button>
    </div>
  );
}

/** Tela de check-in: mostra o QR e avisa quando a entrada é registrada. */
export function MemberCheckinView() {
  const { profile } = useMemberSession();
  const status = useCheckInStatus(true);
  // Só festeja a entrada registrada com a tela aberta: quem já entrou hoje pode precisar do QR de novo
  const first = useRef<string | null | undefined>(undefined);
  if (status && first.current === undefined) first.current = status.checkedInAt;
  const justNow = Boolean(status?.checkedInAt && first.current !== undefined && status.checkedInAt !== first.current);
  const time = status?.checkedInAt ? checkInTime(status.checkedInAt, profile?.academy.timezone) : null;

  if (justNow) {
    return (
      <div className="flex flex-col items-center gap-3 pt-16 text-center" role="status" data-testid="member-checked-in">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--shapeiro-positive)] text-white"><CheckIcon size={30} /></span>
        <h1 className="font-display text-[24px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.doneTitle}</h1>
        <p className="text-[14px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.doneText, { time: time ?? '' })}</p>
        <Link href={profile?.workoutsEnabled ? '/app/treino' : '/app'}
          className="mt-3 inline-flex h-12 items-center justify-center rounded-full bg-[var(--shapeiro-brand-primary)] px-6 text-[15px] font-semibold text-[var(--shapeiro-on-brand)]">
          {profile?.workoutsEnabled ? copy.goWorkout : ptBR.memberApp.workout.backHome}
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-5 pt-4 text-center">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-[24px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{profile?.fullName}</h1>
        <p className="text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.subtitle}</p>
        {time && <p className="text-[13px] text-[var(--shapeiro-positive)]" data-testid="member-checkin-today">{fillTemplate(copy.already, { time })}</p>}
      </div>
      <CheckinQr />
    </div>
  );
}
