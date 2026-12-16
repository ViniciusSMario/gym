'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { Charge } from '@shapeiro/contracts';
import { Button, Drawer, Input, PlusIcon, ReceiptIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { financeApi } from '../../lib/api-ops';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, formatCents, parseMoneyToCents } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { Empty, Panel, PanelHead } from '../home/home-parts';
import { useSession } from '../session-provider';
import { ChargeDrawer, ChargeStatusPill } from './finance-ui';

const copy = ptBR.ops.finance;

/** Mensalidades e cobranças do aluno na ficha, com receber/cancelar/estornar e cobrança avulsa. */
export function MemberChargesCard({ memberId, today, onChanged }: { memberId: string; today: string; onChanged: (message: string) => void }) {
  const { user } = useSession();
  const allowed = hasPermission(user, PERMISSIONS.FINANCE_WRITE);
  const [selected, setSelected] = useState<Charge | null>(null);
  const [creating, setCreating] = useState(false);
  const loader = useCallback((signal?: AbortSignal) => financeApi.charges({ memberId, status: 'all', pageSize: 12 }, signal), [memberId]);
  const list = useApiResource(loader, [memberId], allowed);
  if (!allowed) return null;

  const items = list.data?.items ?? [];
  const openTotal = items.filter((c) => c.status === 'OPEN').reduce((sum, c) => sum + c.amountCents, 0);
  const changed = (message: string) => { setSelected(null); setCreating(false); void list.reload(); onChanged(message); };

  return (
    <Panel testId="member-charges">
      <PanelHead icon={<ReceiptIcon size={16} />} title={copy.memberCard.title}
        hint={openTotal > 0 ? fillTemplate(copy.memberCard.openTotal, { total: formatCents(openTotal) }) : undefined}
        action={(
          <Button variant="ghost" size="sm" leftIcon={<PlusIcon size={14} />} onClick={() => setCreating(true)} data-testid="member-charge-new">
            {copy.newCharge.action}
          </Button>
        )} />
      {list.data && items.length === 0 && <Empty text={copy.memberCard.empty} />}
      {items.length > 0 && (
        <ul className="flex flex-col">
          {items.map((c) => (
            <li key={c.id} className="border-b border-[var(--shapeiro-border)] last:border-0">
              <button type="button" onClick={() => setSelected(c)} data-testid="member-charge-row"
                className="-mx-2 flex w-[calc(100%+16px)] flex-wrap items-center justify-between gap-3 rounded-[12px] px-2 py-2.5 text-left hover:bg-[var(--shapeiro-hover)]">
                <span className="min-w-0">
                  <span className="block truncate text-[14px] text-[var(--shapeiro-ink)]">{c.description}</span>
                  <span className="text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.charges.due, { date: brDate(c.dueDate) })}</span>
                </span>
                <span className="flex items-center gap-2.5">
                  <ChargeStatusPill charge={c} />
                  <span className="tabular-nums text-[14px] font-medium text-[var(--shapeiro-ink)]">{formatCents(c.amountCents)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.data && list.data.totalItems > items.length && (
        <Link href="/admin/mensalidades" className="text-[13px] underline underline-offset-2">{copy.memberCard.seeAll}</Link>
      )}
      <ChargeDrawer charge={selected} timeZone={list.data?.timezone} onClose={() => setSelected(null)} onChanged={(_, message) => changed(message)} />
      {creating && <NewChargeDrawer memberId={memberId} today={today} onClose={() => setCreating(false)} onCreated={() => changed(copy.newCharge.created)} />}
    </Panel>
  );
}

function NewChargeDrawer({ memberId, today, onClose, onCreated }: { memberId: string; today: string; onClose: () => void; onCreated: () => void }) {
  const c = copy.newCharge;
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(today);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const cents = parseMoneyToCents(amount);
  const valid = description.trim().length >= 2 && cents !== null && cents > 0 && /^\d{4}-\d{2}-\d{2}$/.test(dueDate);

  const save = async () => {
    if (!valid || cents === null) return;
    setPending(true); setError(null); setFieldErrors({});
    try {
      await financeApi.createCharge({ memberId, description: description.trim(), amountCents: cents, dueDate });
      onCreated();
    } catch (err) {
      const fb = apiErrorFeedback(err);
      setError(fb.message); setFieldErrors(fb.fieldErrors);
    } finally {
      setPending(false);
    }
  };

  return (
    <Drawer open title={c.title} closeLabel={ptBR.common.close} onClose={() => { if (!pending) onClose(); }}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>{ptBR.common.cancel}</Button>
          <Button variant="primary" loading={pending} disabled={!valid} onClick={() => void save()} data-testid="new-charge-save">{c.save}</Button>
        </>
      )}>
      <div className="flex flex-col gap-4">
        {error && <FormAlert message={error} />}
        <Input autoFocus label={c.description} placeholder={c.descriptionPlaceholder} value={description} maxLength={120}
          onChange={(e) => setDescription(e.target.value)} error={fieldErrors.description} data-testid="new-charge-description" />
        <Input label={c.amount} inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)}
          error={amount && (cents === null || cents <= 0) ? ptBR.validation.invalid : fieldErrors.amountCents} data-testid="new-charge-amount" />
        <Input label={c.dueDate} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} error={fieldErrors.dueDate} />
      </div>
    </Drawer>
  );
}
