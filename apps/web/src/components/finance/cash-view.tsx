'use client';

import { useCallback, useState } from 'react';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { CashMovementType, CashSession, CashSessionDetail, PaymentMethod } from '@shapeiro/contracts';
import {
  BandCard, Button, CardHeading, Drawer, FocusCard, InnerCard, Input, Pagination, ReceiptIcon, Select, SkeletonBlock, StatusPill, UsersIcon, WalletIcon,
} from '@shapeiro/ui';
import { Avatar } from '../member/parts';
import { ptBR } from '../../i18n';
import { financeApi } from '../../lib/api-ops';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { addDaysTo, formatCents, parseMoneyToCents, todayIn } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard } from '../admin-shell';
import { FormAlert } from '../admin/form-alert';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState } from '../admin/page-states';
import { useSession } from '../session-provider';
import { METHOD_ORDER } from './finance-ui';
import { FinanceTabs } from './finance-tabs';

const copy = ptBR.ops.finance.cash;

function dateTime(iso: string | null, tz?: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { timeZone: tz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function differenceText(cents: number): string {
  if (cents === 0) return copy.differenceZero;
  return fillTemplate(cents > 0 ? copy.differenceOver : copy.differenceShort, { amount: formatCents(Math.abs(cents)) });
}

/**
 * "Seu dia" (ADR-025): quanto a pessoa recebeu hoje em cada forma, quanto deveria ter na gaveta e o botão
 * "Fechar o dia". Não existe "abrir caixa": o dia começa sozinho no primeiro recebimento, com o troco da regra.
 */
export function MyDayPanel({ refreshKey, onNotice }: { refreshKey?: unknown; onNotice: (message: string) => void }) {
  const { user, activeUnitId } = useSession();
  const allowed = hasPermission(user, PERMISSIONS.FINANCE_WRITE);
  const tz = user?.accessibleUnits.find((u) => u.id === activeUnitId)?.timezone ?? user?.organization.timezone;
  const today = todayIn(tz);
  const [drawer, setDrawer] = useState<null | 'movement' | 'close'>(null);
  const mineLoader = useCallback((signal?: AbortSignal) => financeApi.myCash(signal), []);
  const mine = useApiResource(mineLoader, [refreshKey], allowed);
  if (!allowed) return null;
  const refresh = (message: string) => { onNotice(message); setDrawer(null); void mine.reload(); };
  const current = mine.data?.current ?? null;

  return (
    <>
      {mine.error && !mine.data ? <AdminErrorState error={mine.error} onRetry={() => void mine.reload()} />
        : !mine.data ? <SkeletonBlock className="h-32" />
          : current ? (
            <DayCard session={current} tz={tz} today={today} onMovement={() => setDrawer('movement')} onClose={() => setDrawer('close')} />
          ) : (
            <InnerCard className="flex items-center gap-3" data-testid="cash-day-empty">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-tint-brand)] text-[var(--shapeiro-tint-brand-ink)]"><WalletIcon size={18} /></span>
              <span>
                <span className="block font-display text-[17px] font-semibold text-[var(--shapeiro-ink)]">{copy.dayTitle}</span>
                <span className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.nothingToday}</span>
              </span>
            </InnerCard>
          )}
      {drawer === 'movement' && current && (
        <MovementDrawer expectedCash={current.totals.expectedCashCents} onClose={() => setDrawer(null)} onSaved={() => refresh(copy.movementSaved)} />
      )}
      {drawer === 'close' && current && (
        <CloseDrawer session={current} onClose={() => setDrawer(null)}
          onClosed={(diff) => refresh(diff === 0 ? copy.closedOk : fillTemplate(copy.closedDiff, { detail: differenceText(diff) }))} />
      )}
    </>
  );
}

/** Financeiro → Fechamentos: os dias fechados da equipe, com alerta quando faltou ou sobrou dinheiro. */
export function CashView() {
  const { user, activeUnitId } = useSession();
  const allowed = hasPermission(user, PERMISSIONS.FINANCE_READ);
  const tz = user?.accessibleUnits.find((u) => u.id === activeUnitId)?.timezone ?? user?.organization.timezone;
  const today = todayIn(tz);
  const [notice, setNotice] = useState<string | null>(null);
  const [viewing, setViewing] = useState<CashSession | null>(null);
  const [reopening, setReopening] = useState<CashSession | null>(null);
  const teamLoader = useCallback((signal?: AbortSignal) => financeApi.sessions({ from: addDaysTo(today, -30), to: today, pageSize: 50 }, signal), [today]);
  const team = useApiResource(teamLoader, [today], allowed);

  if (!allowed) return <AdminAccessDenied permission={PERMISSIONS.FINANCE_READ} />;
  return (
    <>
      <AdminPageHeader title={ptBR.ops.finance.hub.title} />
      <FinanceTabs />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      <BandCard>
        <InnerCard className="flex flex-col gap-3" data-testid="cash-team">
          <CardHeading icon={<UsersIcon size={16} />} title={copy.team} />
          {team.error && !team.data ? <AdminErrorState error={team.error} onRetry={() => void team.reload()} />
            : !team.data ? <SkeletonBlock className="h-24" />
              : team.data.items.length === 0 ? <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noTeam}</p>
                : <SessionList sessions={team.data.items} tz={tz} showUser onView={setViewing} onReopen={setReopening} />}
        </InnerCard>
      </BandCard>
      {viewing && <SessionDrawer session={viewing} tz={tz} onClose={() => setViewing(null)} />}
      {reopening && <ReopenDrawer session={reopening} onClose={() => setReopening(null)}
        onDone={() => { setNotice(copy.reopened); setReopening(null); void team.reload(); }} />}
    </>
  );
}

function DayCard({ session, tz, today, onMovement, onClose }: {
  session: CashSessionDetail; tz?: string; today: string; onMovement: () => void; onClose: () => void;
}) {
  const t = session.totals;
  const openedDay = new Date(session.openedAt).toLocaleDateString('en-CA', { timeZone: tz });
  const old = openedDay < today;
  const methods = METHOD_ORDER.filter((m) => (t.byMethod[m] ?? 0) !== 0);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.2fr]" data-testid="cash-day">
      <FocusCard eyebrow={old ? fillTemplate(copy.dayOld, { date: dateTime(session.openedAt, tz) }) : copy.dayTitle}
        title={formatCents(t.receivedCents - t.refundedCents)} icon={<WalletIcon size={18} />} data-testid="cash-open-card">
        <p className="text-[13px] text-[var(--shapeiro-focus-muted)]">
          {fillTemplate(copy.drawerShould, { amount: formatCents(t.expectedCashCents) })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="focus-light" size="sm" onClick={onClose} data-testid="cash-close">{copy.closeAction}</Button>
          <Button variant="focus-ghost" size="sm" onClick={onMovement} data-testid="cash-movement">{copy.movementAction}</Button>
        </div>
      </FocusCard>
      <InnerCard className="flex flex-col gap-2 text-[14px]">
        <CardHeading icon={<ReceiptIcon size={16} />} title={copy.byMethod} />
        {methods.length === 0 ? <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noEntries}</p> : methods.map((m) => (
          <Row key={m} label={ptBR.ops.payment[m as PaymentMethod]} value={formatCents(t.byMethod[m] ?? 0)} testId={`cash-method-${m}`} />
        ))}
        <details className="mt-1 border-t border-[var(--shapeiro-border)] pt-2 text-[13px]">
          <summary className="cursor-pointer text-[var(--shapeiro-ink-muted)]">{copy.entries} ({session.entries.length})</summary>
          <div className="mt-2 flex flex-col gap-1">
            <Row label={copy.openingLabel} value={formatCents(session.openingCents)} muted />
            {t.refundedCents > 0 && <Row label={copy.refunded} value={`− ${formatCents(t.refundedCents)}`} muted />}
            {t.supplyCents > 0 && <Row label={copy.supply} value={`+ ${formatCents(t.supplyCents)}`} muted />}
            {t.withdrawalCents > 0 && <Row label={copy.withdrawal} value={`− ${formatCents(t.withdrawalCents)}`} muted />}
          </div>
          <Entries session={session} tz={tz} />
        </details>
      </InnerCard>
    </div>
  );
}

function Entries({ session, tz }: { session: CashSessionDetail; tz?: string }) {
  if (session.entries.length === 0) return <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noEntries}</p>;
  return (
    <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]" data-testid="cash-entries">
      {session.entries.map((e) => (
        <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
          <span className="min-w-0">
            <span className="block truncate text-[14px] text-[var(--shapeiro-ink)]">{e.memberName ? `${e.memberName} · ${e.description}` : e.description}</span>
            <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">
              {copy.entryType[e.type]} · {ptBR.ops.payment[e.method]} · {dateTime(e.at, tz)}{e.byName ? ` · ${e.byName}` : ''}
            </span>
          </span>
          <span className="tabular-nums text-[14px] font-medium" style={{ color: e.amountCents < 0 ? 'var(--shapeiro-ink-soft)' : 'var(--shapeiro-ink)' }}>
            {e.amountCents < 0 ? `− ${formatCents(-e.amountCents)}` : formatCents(e.amountCents)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Row({ label, value, muted, testId }: { label: string; value: string; muted?: boolean; testId?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3" data-testid={testId}>
      <span className="text-[var(--shapeiro-ink-muted)]">{label}</span>
      <span className={`tabular-nums ${muted ? 'text-[var(--shapeiro-ink-soft)]' : 'font-medium text-[var(--shapeiro-ink)]'}`}>{value}</span>
    </div>
  );
}

function SessionList({ sessions, tz, showUser, onView, onReopen }: {
  sessions: CashSession[]; tz?: string; showUser: boolean; onView: (s: CashSession) => void; onReopen?: (s: CashSession) => void;
}) {
  const PER_PAGE = 8;
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(sessions.length / PER_PAGE));
  const shown = sessions.slice((Math.min(page, pages) - 1) * PER_PAGE, Math.min(page, pages) * PER_PAGE);
  return (
    <>
    <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]">
      {shown.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5" data-testid="cash-session-row">
          <span className="flex min-w-0 items-center gap-3">
          {showUser && <Avatar name={s.userName} size={34} />}
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2 text-[14px] text-[var(--shapeiro-ink)]">
              {showUser && <span className="font-medium">{s.userName}</span>}
              <StatusPill tone={s.status === 'OPEN' ? 'positive' : 'neutral'} showDot={false}>{s.status === 'OPEN' ? copy.statusOpen : copy.statusClosed}</StatusPill>
              {s.alert && <StatusPill tone="warning" showDot={false}>{copy.alert} {formatCents(s.differenceCents ?? 0)}</StatusPill>}
            </span>
            <span className="text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">
              {fillTemplate(copy.sessionLine, { opened: dateTime(s.openedAt, tz), closed: s.closedAt ? dateTime(s.closedAt, tz) : '…' })}
              {' · '}{copy.received} {formatCents(s.totals.receivedCents - s.totals.refundedCents)}
              {s.differenceCents !== null && !s.alert && ` · ${copy.difference} ${formatCents(s.differenceCents)}`}
              {s.reopenReason && ` · ${fillTemplate(copy.reopenedLine, { reason: s.reopenReason })}`}
            </span>
          </span>
          </span>
          <span className="flex gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => onView(s)}>{copy.details}</Button>
            {onReopen && s.status === 'CLOSED' && (
              <Button variant="ghost" size="sm" onClick={() => onReopen(s)} data-testid="cash-reopen">{copy.reopen}</Button>
            )}
          </span>
        </li>
      ))}
    </ul>
    <Pagination page={Math.min(page, pages)} pages={pages} onPage={setPage} />
    </>
  );
}

function SessionDrawer({ session, tz, onClose }: { session: CashSession; tz?: string; onClose: () => void }) {
  const loader = useCallback((signal?: AbortSignal) => financeApi.session(session.id, signal), [session.id]);
  const detail = useApiResource(loader, [session.id]);
  return (
    <Drawer open title={session.userName} subtitle={fillTemplate(copy.sessionLine, { opened: dateTime(session.openedAt, tz), closed: session.closedAt ? dateTime(session.closedAt, tz) : '…' })}
      closeLabel={ptBR.common.close} onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>{ptBR.common.close}</Button>}>
      <div className="flex flex-col gap-3 text-[14px]">
        <Row label={copy.openingLabel} value={formatCents(session.openingCents)} />
        <Row label={copy.expected} value={formatCents(session.totals.expectedCashCents)} />
        {session.countedCents !== null && <Row label={copy.counted.replace(' (R$)', '')} value={formatCents(session.countedCents)} />}
        {session.differenceCents !== null && <Row label={copy.difference} value={formatCents(session.differenceCents)} />}
        {session.closeNote && <p className="text-[13px] text-[var(--shapeiro-ink-soft)]">{session.closeNote}</p>}
        {detail.error ? <FormAlert message={detail.error.message} /> : !detail.data ? <SkeletonBlock className="h-24" /> : <Entries session={detail.data} tz={tz} />}
      </div>
    </Drawer>
  );
}

function MovementDrawer({ expectedCash, onClose, onSaved }: { expectedCash: number; onClose: () => void; onSaved: () => void }) {
  const [type, setType] = useState<CashMovementType>('WITHDRAWAL');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cents = parseMoneyToCents(amount);
  const tooMuch = type === 'WITHDRAWAL' && cents !== null && cents > expectedCash;
  const valid = cents !== null && cents > 0 && !tooMuch && reason.trim().length >= 3;
  const save = async () => {
    if (!valid || cents === null) return;
    setPending(true); setError(null);
    try {
      await financeApi.movement({ type, amountCents: cents, reason: reason.trim() });
      onSaved();
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };
  return (
    <Drawer open title={copy.movementTitle} closeLabel={ptBR.common.close} onClose={() => { if (!pending) onClose(); }}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>{ptBR.common.cancel}</Button>
          <Button variant="primary" loading={pending} disabled={!valid} onClick={() => void save()} data-testid="movement-save">{copy.movementSave}</Button>
        </>
      )}>
      <div className="flex flex-col gap-4">
        {error && <FormAlert message={error} />}
        <Select label={copy.movementType} value={type} onChange={(e) => setType(e.target.value as CashMovementType)} data-testid="movement-type">
          <option value="WITHDRAWAL">{copy.withdrawal}</option>
          <option value="SUPPLY">{copy.supply}</option>
        </Select>
        <Input label={copy.movementAmount} inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)}
          error={amount && (cents === null || cents <= 0) ? ptBR.validation.invalid : tooMuch ? `${copy.expected}: ${formatCents(expectedCash)}` : undefined}
          data-testid="movement-amount" />
        <Input label={copy.movementReason} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} data-testid="movement-reason"
          hint={reason && reason.trim().length < 3 ? ptBR.ops.finance.drawer.reasonMin : undefined} />
      </div>
    </Drawer>
  );
}

function CloseDrawer({ session, onClose, onClosed }: { session: CashSessionDetail; onClose: () => void; onClosed: (difference: number) => void }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cents = amount.trim() === '' ? null : parseMoneyToCents(amount);
  const diff = cents === null ? null : cents - session.totals.expectedCashCents;
  const close = async () => {
    if (cents === null) return;
    setPending(true); setError(null);
    try {
      const out = await financeApi.closeCash(cents, note.trim() || null);
      onClosed(out.differenceCents);
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };
  return (
    <Drawer open title={copy.closeTitle} closeLabel={ptBR.common.close} onClose={() => { if (!pending) onClose(); }}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>{ptBR.common.cancel}</Button>
          <Button variant="primary" loading={pending} disabled={cents === null} onClick={() => void close()} data-testid="close-confirm">{copy.closeConfirm}</Button>
        </>
      )}>
      <div className="flex flex-col gap-4">
        {error && <FormAlert message={error} />}
        <div className="flex items-baseline justify-between rounded-[var(--shapeiro-radius-control)] bg-[var(--shapeiro-field)] px-4 py-3 text-[14px]">
          <span className="text-[var(--shapeiro-ink-muted)]">{copy.expected}</span>
          <span className="font-display text-[20px] font-medium tabular-nums">{formatCents(session.totals.expectedCashCents)}</span>
        </div>
        <Input autoFocus label={copy.counted} inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)}
          error={amount && cents === null ? ptBR.validation.invalid : undefined} data-testid="close-counted" />
        {diff !== null && (
          <p className="text-[14px] font-medium" data-testid="close-difference"
            style={{ color: diff === 0 ? 'var(--shapeiro-positive)' : 'var(--shapeiro-warning)' }}>{differenceText(diff)}</p>
        )}
        <Input label={copy.note} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Drawer>
  );
}

function ReopenDrawer({ session, onClose, onDone }: { session: CashSession; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reopen = async () => {
    setPending(true); setError(null);
    try {
      await financeApi.reopen(session.id, reason.trim());
      onDone();
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };
  return (
    <Drawer open title={copy.reopenTitle} closeLabel={ptBR.common.close} onClose={() => { if (!pending) onClose(); }}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>{ptBR.common.cancel}</Button>
          <Button variant="primary" loading={pending} disabled={reason.trim().length < 3} onClick={() => void reopen()} data-testid="reopen-confirm">{copy.reopen}</Button>
        </>
      )}>
      <div className="flex flex-col gap-4">
        {error && <FormAlert message={error} />}
        <p className="text-[14px] text-[var(--shapeiro-ink)]">{session.userName}</p>
        <Input autoFocus label={copy.reopenReason} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} data-testid="reopen-reason" />
      </div>
    </Drawer>
  );
}
