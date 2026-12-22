'use client';

import { useState } from 'react';
import type { MemberAccount, MemberCharge } from '@shapeiro/contracts';
import { Button, CheckIcon, Drawer } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { copyText } from '../../lib/copy-text';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { memberApi } from '../../lib/member-api';
import { formatCents, isoToBrDate } from '../../lib/ops-format';
import { whatsappLink } from '../../lib/whatsapp-link';
import { FormAlert } from '../admin/form-alert';
import { QrCode } from '../qr-code';

const copy = ptBR.memberApp.account.pix;

/**
 * Pagar uma cobrança por Pix: copia e cola (ou QR para outro aparelho) e o "já paguei", que só avisa
 * a recepção. Quem dá baixa é ela, depois de ver o dinheiro no extrato.
 */
export function MemberPixDrawer({ charge, receiverName, academyPhone, memberName, timeZone, onClose, onAccount }: {
  charge: MemberCharge; receiverName: string; academyPhone: string | null | undefined; memberName: string; timeZone?: string;
  onClose: () => void; onAccount: (account: MemberAccount) => void;
}) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const [showQr, setShowQr] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = charge.pixCode;
  if (!code) return null;

  const notify = async () => {
    setPending(true); setError(null);
    try {
      onAccount(await memberApi.pixNotice(charge.id));
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };
  const amount = formatCents(charge.amountCents);

  return (
    <Drawer open title={copy.title} subtitle={charge.description} closeLabel={ptBR.common.close} onClose={() => { if (!pending) onClose(); }}>
      <div className="flex flex-col gap-5" data-testid="member-pix">
        <div>
          <p className="font-display text-[32px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[var(--shapeiro-ink)]">{amount}</p>
          <p className="mt-2 text-[14px] text-[var(--shapeiro-ink-soft)]">{copy.to} <strong className="font-semibold text-[var(--shapeiro-ink)]" data-testid="member-pix-receiver">{receiverName}</strong></p>
        </div>

        <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[14px] text-[var(--shapeiro-ink-soft)]">
          {copy.steps.map((step) => <li key={step}>{step}</li>)}
        </ol>

        <div className="flex flex-col gap-2">
          <Button variant="accent" className="h-12 w-full text-[15px]" leftIcon={copied === 'yes' ? <CheckIcon size={16} /> : undefined}
            onClick={() => void copyText(code).then((ok) => setCopied(ok ? 'yes' : 'failed'))} data-testid="member-pix-copy">
            {copied === 'yes' ? copy.copied : copy.copy}
          </Button>
          <p className="sr-only" role="status">{copied === 'yes' ? copy.copied : ''}</p>
          {copied === 'failed' && (
            <label className="flex flex-col gap-1.5 text-[13px] text-[var(--shapeiro-ink-soft)]">
              {copy.copyByHand}
              <textarea readOnly rows={4} value={code} onFocus={(e) => e.currentTarget.select()}
                className="w-full break-all rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] p-3 text-[13px] text-[var(--shapeiro-ink)]" />
            </label>
          )}
          <Button className="h-11 w-full" onClick={() => setShowQr((v) => !v)} aria-expanded={showQr} data-testid="member-pix-qr-toggle">{showQr ? copy.hideQr : copy.showQr}</Button>
          {showQr && <div className="flex justify-center pt-2"><QrCode value={code} label={copy.qrLabel} size={240} testId="member-pix-qr" /></div>}
        </div>

        <div className="flex flex-col gap-3 border-t border-[var(--shapeiro-border)] pt-4">
          {error && <FormAlert message={error} />}
          {charge.pixNoticeAt ? (
            <>
              <p className="text-[14px] text-[var(--shapeiro-positive)]" role="status" data-testid="member-pix-noticed">
                {fillTemplate(copy.noticed, { date: isoToBrDate(charge.pixNoticeAt, timeZone) })}
              </p>
              {academyPhone && (
                <a href={whatsappLink(academyPhone, fillTemplate(copy.receiptMessage, { name: memberName, value: amount, what: charge.description }))}
                  target="_blank" rel="noreferrer" data-testid="member-pix-receipt"
                  className="inline-flex h-11 items-center justify-center rounded-full border border-[var(--shapeiro-border-strong)] px-5 text-[14px] font-medium text-[var(--shapeiro-ink)]">{copy.sendReceipt}</a>
              )}
            </>
          ) : (
            <>
              <Button className="h-11 w-full" loading={pending} onClick={() => void notify()} data-testid="member-pix-notice">{copy.paid}</Button>
              <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.paidHint}</p>
            </>
          )}
        </div>
      </div>
    </Drawer>
  );
}
