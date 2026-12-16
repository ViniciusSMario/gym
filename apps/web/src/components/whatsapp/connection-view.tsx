'use client';

import { useCallback, useEffect, useState } from 'react';
import { PERMISSIONS } from '@shapeiro/contracts';
import { BandCard, Button, ConfirmDialog, InboxIcon, InnerCard, SkeletonBlock, StatusPill } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { whatsappApi } from '../../lib/api-crm';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { formatPhone, isoToBrDate } from '../../lib/ops-format';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied } from '../admin/page-states';
import { WhatsappTabs } from '../admin/section-tabs';
import { QrCode } from '../qr-code';
import { useCrmAccess } from './parts';

const copy = ptBR.crm.connection;

export function ConnectionView() {
  const { canRead, isOwner, tz } = useCrmAccess();
  const loader = useCallback((signal?: AbortSignal) => whatsappApi.status(signal), []);
  const status = useApiResource(loader, [], canRead);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const s = status.data;
  const { setData } = status;
  const moving = s?.state === 'qr' || s?.state === 'connecting';

  useEffect(() => {
    if (!canRead) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') whatsappApi.status().then(setData).catch(() => undefined);
    }, moving ? 2_000 : 10_000);
    return () => window.clearInterval(timer);
  }, [canRead, moving, setData]);

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.CRM_READ} />;
  const act = async (go: () => Promise<typeof s>) => {
    setPending(true); setError(null);
    try { const next = await go(); if (next) setData(next); setAsking(false); } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };

  return (
    <>
      <AdminPageHeader title={ptBR.crm.title} />
      <WhatsappTabs />
      {error && !asking && <FormAlert message={error} />}
      <BandCard>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.4fr_1fr]">
          <InnerCard className="flex flex-col justify-center gap-5 sm:p-8" data-testid="wa-connection" data-state={s?.state}>
            {!s ? <SkeletonBlock className="h-64 w-full" rounded="card" /> : s.state === 'connected' ? (
              <div className="flex flex-col items-start gap-4">
                <StatusPill tone="positive">{copy.connected}</StatusPill>
                <p className="font-display text-[38px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[var(--shapeiro-ink)]">{formatPhone(s.number)}</p>
                {s.connectedAt && <p className="text-[14px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.since, { date: isoToBrDate(s.connectedAt, tz) })}</p>}
                {s.simulated && <p className="text-[14px] text-[var(--shapeiro-ink-soft)]">{ptBR.crm.simulated}</p>}
                {isOwner && <Button variant="secondary" onClick={() => setAsking(true)} data-testid="wa-disconnect">{copy.disconnect}</Button>}
              </div>
            ) : s.state === 'qr' && s.qr ? (
              <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
                <QrCode value={s.qr} label={copy.qrAlt} size={264} testId="wa-qr" />
                <div className="flex flex-col gap-4">
                  <h2 className="font-display text-[22px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.qrTitle}</h2>
                  <ol className="flex list-decimal flex-col gap-2 pl-5 text-[15px] text-[var(--shapeiro-ink-soft)]">{copy.steps.map((x) => <li key={x}>{x}</li>)}</ol>
                </div>
              </div>
            ) : s.state === 'connecting' ? (
              <p role="status" className="py-16 text-center text-[16px] font-medium text-[var(--shapeiro-ink-soft)]">{copy.connecting}</p>
            ) : (
              <div className="flex flex-col items-start gap-4">
                <span className="grid h-12 w-12 place-items-center rounded-[16px] bg-[var(--shapeiro-tint-brand)] text-[var(--shapeiro-tint-brand-ink)]"><InboxIcon size={22} /></span>
                <h2 className="font-display text-[28px] font-semibold leading-tight tracking-[-0.015em] text-[var(--shapeiro-ink)]">{copy.off}</h2>
                <p className="max-w-md text-[15px] text-[var(--shapeiro-ink-soft)]">{isOwner ? copy.offHint : copy.onlyOwner}</p>
                {isOwner && <Button variant="accent" loading={pending} onClick={() => void act(whatsappApi.connect)} data-testid="wa-connect">{copy.connect}</Button>}
              </div>
            )}
          </InnerCard>
          <section className="rounded-[22px] bg-[var(--shapeiro-tint-sand)] p-6 text-[var(--shapeiro-ink)]">
            <h2 className="font-display text-[17px] font-semibold">{copy.careTitle}</h2>
            <ul className="mt-3 flex flex-col gap-3 text-[14.5px] leading-[1.5]">{copy.care.map((x) => <li key={x}>{x}</li>)}</ul>
          </section>
        </div>
      </BandCard>
      <ConfirmDialog open={asking} tone="danger" title={copy.disconnectTitle} description={copy.disconnectText} confirmLabel={copy.disconnect} loading={pending} error={asking ? error : null}
        onConfirm={() => void act(whatsappApi.disconnect)} onCancel={() => setAsking(false)} />
    </>
  );
}
