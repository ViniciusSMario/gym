'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { Charge, ChargeDisplayStatus, PaymentMethod } from '@shapeiro/contracts';
import { Button, Drawer, Input, Select, StatusPill, type StatusTone } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { financeApi } from '../../lib/api-ops';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, formatCents, isoToBrDate } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { FormAlert } from '../admin/form-alert';
import { useSession } from '../session-provider';

const copy = ptBR.ops.finance;

/** Ordem do seletor: Pix e dinheiro primeiro, como no balcão. */
export const METHOD_ORDER: PaymentMethod[] = ['PIX', 'CASH', 'CARD', 'BANK_TRANSFER', 'OTHER'];

export function chargeTone(status: ChargeDisplayStatus): StatusTone {
  if (status === 'OVERDUE') return 'urgent';
  if (status === 'DUE_TODAY') return 'warning';
  if (status === 'PAID') return 'positive';
  return 'neutral';
}

export function ChargeStatusPill({ charge }: { charge: Charge }) {
  return (
    <>
    <StatusPill tone={chargeTone(charge.displayStatus)} showDot={false}>
      {copy.display[charge.displayStatus]}
      {charge.displayStatus === 'OVERDUE' && ` ${fillTemplate(copy.daysLate, { days: charge.daysLate })}`}
    </StatusPill>
    {charge.pixNoticeAt && <StatusPill tone="positive" showDot={false} data-testid="charge-pix-pill">{copy.charges.pixPill}</StatusPill>}
    </>
  );
}

function Line({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-[14px]">
      <dt className="text-[var(--shapeiro-ink-muted)]">{label}</dt>
      <dd className="text-right tabular-nums text-[var(--shapeiro-ink)]">{value}</dd>
    </div>
  );
}

/**
 * Gaveta de uma cobrança: receber (no caixa de quem está logado), cancelar (gerente/dono) ou estornar.
 */
export function ChargeDrawer({ charge, timeZone, onClose, onChanged }: {
  charge: Charge | null;
  timeZone?: string;
  onClose: () => void;
  onChanged: (charge: Charge, message: string) => void;
}) {
  const { user } = useSession();
  const canReceive = hasPermission(user, PERMISSIONS.FINANCE_WRITE);
  const canCancel = hasPermission(user, PERMISSIONS.FINANCE_READ);
  const canRefund = hasPermission(user, PERMISSIONS.FINANCE_REFUND);
  const [mode, setMode] = useState<'view' | 'cancel' | 'refund'>('view');
  const [method, setMethod] = useState<PaymentMethod>('PIX');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMode('view'); setReason(''); setError(null); setMethod('PIX');
  }, [charge?.id]);

  if (!charge) return null;
  const run = async (action: () => Promise<Charge>, message: string) => {
    setPending(true); setError(null);
    try {
      const updated = await action();
      onChanged(updated, message);
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };
  const reasonOk = reason.trim().length >= 3;
  const d = copy.drawer;

  const footer = mode === 'view' ? (
    <>
      <Button variant="secondary" onClick={onClose} disabled={pending}>{ptBR.common.close}</Button>
      {charge.status === 'OPEN' && canReceive && (
        <Button variant="primary" loading={pending} data-testid="charge-receive-confirm"
          onClick={() => void run(() => financeApi.receive(charge.id, method), d.received)}>
          {fillTemplate(d.receive, { amount: formatCents(charge.amountCents) })}
        </Button>
      )}
    </>
  ) : (
    <>
      <Button variant="secondary" onClick={() => { setMode('view'); setError(null); }} disabled={pending}>{ptBR.common.back}</Button>
      <Button variant="primary" loading={pending} disabled={!reasonOk} data-testid="charge-reason-confirm"
        onClick={() => void run(
          () => mode === 'cancel' ? financeApi.cancelCharge(charge.id, reason.trim()) : financeApi.refund(charge.payment!.id, reason.trim()),
          mode === 'cancel' ? d.canceled : d.refunded,
        )}>
        {mode === 'cancel' ? d.cancelConfirm : d.refundConfirm}
      </Button>
    </>
  );

  return (
    <Drawer open title={charge.description} subtitle={charge.memberName} closeLabel={ptBR.common.close}
      onClose={() => { if (!pending) onClose(); }} footer={footer}>
      <div className="flex flex-col gap-4" data-testid="charge-drawer">
        <dl className="divide-y divide-[var(--shapeiro-border)]">
          <Line label={d.amount} value={<span className="font-display text-[22px] font-medium tracking-[-0.01em]">{formatCents(charge.amountCents)}</span>} />
          <Line label={d.status} value={<span className="flex flex-wrap justify-end gap-1.5"><ChargeStatusPill charge={charge} /></span>} />
          <Line label={d.dueDate} value={brDate(charge.dueDate)} />
          {charge.periodStart && charge.periodEnd && <Line label={d.period} value={`${brDate(charge.periodStart)} → ${brDate(charge.periodEnd)}`} />}
          <Line label={d.kind} value={copy.kind[charge.kind]} />
          <Line label={d.member} value={<Link className="underline underline-offset-2" href={`/admin/alunos/${charge.memberId}`}>{charge.memberName}</Link>} />
        </dl>

        {charge.pixNoticeAt && (
          <div className="flex flex-col items-start gap-2 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] p-4" data-testid="charge-pix-notice">
            <p className="text-[14px] text-[var(--shapeiro-ink)]">{fillTemplate(d.pixNotice, { date: isoToBrDate(charge.pixNoticeAt, timeZone) })}</p>
            {canReceive && mode === 'view' && (
              <Button variant="secondary" size="sm" disabled={pending} onClick={() => void run(() => financeApi.dismissPixNotice(charge.id), d.pixDismissed)} data-testid="charge-pix-dismiss">{d.pixMissing}</Button>
            )}
          </div>
        )}

        {charge.payment && (
          <p className="text-[13px] text-[var(--shapeiro-ink-soft)]">
            {fillTemplate(d.receivedBy, { name: charge.payment.receivedByName ?? '—', date: isoToBrDate(charge.payment.receivedAt, timeZone),
              method: ptBR.ops.payment[charge.payment.method] })}
          </p>
        )}
        {charge.refunds.map((r) => (
          <p key={r.id} className="text-[13px] text-[var(--shapeiro-ink-muted)]">
            {fillTemplate(d.refundLine, { name: r.refundedByName ?? '—', date: isoToBrDate(r.refundedAt, timeZone), reason: r.refundReason ?? '' })}
            {' '}({formatCents(r.amountCents)}, {ptBR.ops.payment[r.method]})
          </p>
        ))}
        {charge.status === 'CANCELED' && (
          <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(d.canceledBy, { name: charge.canceledByName ?? '—', reason: charge.cancelReason ?? '' })}</p>
        )}

        {error && <FormAlert message={error} />}

        {mode === 'view' && charge.status === 'OPEN' && canReceive && (
          <Select label={d.method} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} data-testid="charge-method">
            {METHOD_ORDER.map((m) => <option key={m} value={m}>{ptBR.ops.payment[m]}</option>)}
          </Select>
        )}

        {mode === 'view' && (
          <div className="flex flex-wrap gap-2">
            {charge.status === 'OPEN' && canCancel && (
              <Button variant="ghost" size="sm" onClick={() => setMode('cancel')} data-testid="charge-cancel">{d.cancelTitle}</Button>
            )}
            {charge.status === 'PAID' && charge.payment && canRefund && (
              <Button variant="ghost" size="sm" onClick={() => setMode('refund')} data-testid="charge-refund">{d.refundTitle}</Button>
            )}
          </div>
        )}

        {mode !== 'view' && (
          <div className="flex flex-col gap-3 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] p-4">
            <p className="font-medium text-[var(--shapeiro-ink)]">{mode === 'cancel' ? d.cancelTitle : d.refundTitle}</p>
            <p className="text-[13px] text-[var(--shapeiro-ink-soft)]">{mode === 'cancel' ? d.cancelHint : d.refundHint}</p>
            <Input autoFocus label={mode === 'cancel' ? d.cancelReason : d.refundReason} value={reason}
              onChange={(e) => setReason(e.target.value)} maxLength={500} data-testid="charge-reason"
              hint={reason && !reasonOk ? d.reasonMin : undefined} />
          </div>
        )}
      </div>
    </Drawer>
  );
}
