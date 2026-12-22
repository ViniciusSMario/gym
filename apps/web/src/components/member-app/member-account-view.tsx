'use client';

import { useCallback, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { MemberAccount, MemberCharge } from '@shapeiro/contracts';
import { ArrowRightIcon, Button, InnerCard, Input, LogOutIcon, StatusPill, type StatusTone } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { memberApi } from '../../lib/member-api';
import { brDate, formatCents, formatPhone, isoToBrDate } from '../../lib/ops-format';
import { useApiResource } from '../../lib/use-api-resource';
import { whatsappLink } from '../../lib/whatsapp-link';
import { FormAlert } from '../admin/form-alert';
import { InstallButton } from '../install/install-app';
import { ThemeSwitch } from '../theme-switch';
import { useMemberSession } from './member-session';
import { MemberPixDrawer } from './member-pix';
import { MemberHeading } from './member-shell';
import { MemberError, MemberLoading } from './member-today-view';

const copy = ptBR.memberApp.account;

const SITUATION_TONE: Record<NonNullable<MemberAccount['plan']>['situation'], StatusTone> = {
  OK: 'positive', OVERDUE: 'urgent', FROZEN: 'neutral', NOT_STARTED: 'neutral', EXPIRED: 'warning',
};

function PlanCard({ plan }: { plan: MemberAccount['plan'] }) {
  if (!plan) return <InnerCard className="text-[14px] text-[var(--shapeiro-ink-muted)]" data-testid="account-plan">{copy.noPlan}</InnerCard>;
  const dates = plan.situation === 'NOT_STARTED'
    ? fillTemplate(copy.startsOn, { date: brDate(plan.startsOn) })
    : plan.validUntil
      ? fillTemplate(plan.situation === 'EXPIRED' ? copy.expiredOn : plan.autoRenew ? copy.renewsOn : copy.validUntil, { date: brDate(plan.validUntil) })
      : null;
  return (
    <InnerCard className="flex flex-col gap-3" data-testid="account-plan">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 font-display text-[18px] font-semibold leading-snug text-[var(--shapeiro-ink)]">{plan.name}</p>
        <StatusPill tone={SITUATION_TONE[plan.situation]} data-testid="account-situation">{copy.situation[plan.situation]}</StatusPill>
      </div>
      <dl className="flex flex-col gap-1.5 text-[14px]">
        <div className="flex justify-between gap-3"><dt className="text-[var(--shapeiro-ink-muted)]">{copy.price}</dt><dd className="tabular-nums text-[var(--shapeiro-ink)]">{formatCents(plan.priceCents)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="shrink-0 text-[var(--shapeiro-ink-muted)]">{copy.modalities}</dt>
          <dd className="text-right text-[var(--shapeiro-ink)]">{plan.modalities.length ? plan.modalities.join(', ') : copy.allModalities}</dd></div>
      </dl>
      {dates && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{dates}</p>}
    </InnerCard>
  );
}

function OpenCharge({ charge, timeZone, onPay }: { charge: MemberCharge; timeZone?: string; onPay: () => void }) {
  const overdue = charge.displayStatus === 'OVERDUE';
  return (
    <li className="flex flex-col gap-3 px-4 py-3" data-testid="account-open-charge">
      <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[14px] font-medium leading-snug text-[var(--shapeiro-ink)]">{charge.description}</p>
        <p className={`text-[13px] ${overdue ? 'text-[var(--shapeiro-accent)]' : 'text-[var(--shapeiro-ink-muted)]'}`}>
          {overdue ? fillTemplate(copy.overdue, { date: brDate(charge.dueDate), days: charge.daysLate })
            : charge.displayStatus === 'DUE_TODAY' ? copy.dueToday : fillTemplate(copy.due, { date: brDate(charge.dueDate) })}
        </p>
      </div>
      <span className="shrink-0 text-[15px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{formatCents(charge.amountCents)}</span>
      </div>
      {charge.pixNoticeAt && <p className="text-[13px] text-[var(--shapeiro-positive)]" data-testid="account-pix-sent">{fillTemplate(copy.pixSent, { date: isoToBrDate(charge.pixNoticeAt, timeZone) })}</p>}
      {charge.pixCode && (
        <Button variant={charge.pixNoticeAt ? 'secondary' : 'accent'} className="h-11 w-full" onClick={onPay} data-testid="account-pay-pix">
          {charge.pixNoticeAt ? copy.pixAgain : copy.payPix}
        </Button>
      )}
    </li>
  );
}

function PasswordForm() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: FieldErrors = {};
    if (!current) found.currentPassword = copy.password.needCurrent;
    if (next.length < 8) found.newPassword = ptBR.memberApp.activate.short;
    else if (next !== confirm) found.confirm = ptBR.memberApp.activate.mismatch;
    setErrors(found); setFailure(null);
    if (Object.keys(found).length) return;
    setPending(true);
    try {
      await memberApi.changePassword({ currentPassword: current, newPassword: next });
      setCurrent(''); setNext(''); setConfirm(''); setOpen(false); setSaved(true);
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setErrors(feedback.fieldErrors);
      if (!Object.keys(feedback.fieldErrors).length) setFailure(feedback.message);
    } finally {
      setPending(false);
    }
  };

  if (!open) {
    return (
      <div className="flex items-center justify-between gap-3">
        <span className="text-[14px] text-[var(--shapeiro-ink)]" role="status">{saved ? copy.password.saved : copy.password.label}</span>
        <Button size="sm" className="h-10" onClick={() => { setOpen(true); setSaved(false); }} data-testid="account-password-open">{copy.password.change}</Button>
      </div>
    );
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)} noValidate>
      <Input label={copy.password.current} type="password" autoComplete="current-password" value={current} error={errors.currentPassword} onChange={(e) => setCurrent(e.target.value)} data-testid="account-password-current" />
      <Input label={copy.password.next} type="password" autoComplete="new-password" value={next} error={errors.newPassword} hint={ptBR.memberApp.activate.passwordHint} onChange={(e) => setNext(e.target.value)} data-testid="account-password-new" />
      <Input label={copy.password.confirm} type="password" autoComplete="new-password" value={confirm} error={errors.confirm} onChange={(e) => setConfirm(e.target.value)} data-testid="account-password-confirm" />
      <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.password.hint}</p>
      {failure && <FormAlert message={failure} />}
      <div className="flex gap-2">
        <Button className="h-11 flex-1" onClick={() => { setOpen(false); setErrors({}); setFailure(null); }}>{copy.password.back}</Button>
        <Button variant="accent" type="submit" className="h-11 flex-1" loading={pending} data-testid="account-password-save">{copy.password.save}</Button>
      </div>
    </form>
  );
}

/** "Minha conta": plano, mensalidades, contato, senha, tema e sair. */
export function MemberAccountView() {
  const { profile, logout } = useMemberSession();
  const loader = useCallback((signal?: AbortSignal) => memberApi.account(signal), []);
  const resource = useApiResource(loader, [], true);
  const data = resource.data;
  const phone = profile?.academy.phone;
  const timeZone = profile?.academy.timezone;
  const [payingId, setPayingId] = useState<string | null>(null);
  const paying = data?.open.find((c) => c.id === payingId) ?? null;
  const total = data?.open.reduce((sum, c) => sum + c.amountCents, 0) ?? 0;

  return (
    <>
      <div className="px-1">
        <h1 className="font-display text-[24px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{profile?.fullName}</h1>
        <p className="break-all text-[14px] text-[var(--shapeiro-ink-muted)]">{data ? [data.email, data.phone ? formatPhone(data.phone) : null].filter(Boolean).join(' · ') : profile?.email}</p>
      </div>

      {resource.error && !data ? <MemberError message={resource.error.message} onRetry={() => void resource.reload()} /> : !data ? <MemberLoading /> : (
        <>
          <section className="flex flex-col gap-2">
            <MemberHeading>{copy.plan}</MemberHeading>
            <PlanCard plan={data.plan} />
            <Link href="/app/documentos" data-testid="account-documents"
              className="flex h-12 items-center justify-between gap-3 rounded-[var(--shapeiro-radius-card)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-4 text-[14px] font-medium text-[var(--shapeiro-ink)]">
              {ptBR.memberApp.documents.accountLink}<ArrowRightIcon size={18} className="text-[var(--shapeiro-ink-muted)]" />
            </Link>
          </section>

          <section className="flex flex-col gap-2">
            <MemberHeading>{copy.open}</MemberHeading>
            <InnerCard padding="none">
              {data.open.length === 0 ? <p className="p-4 text-[14px] text-[var(--shapeiro-ink-muted)]" data-testid="account-no-open">{copy.noOpen}</p> : (
                <>
                  <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]">{data.open.map((c) => <OpenCharge key={c.id} charge={c} timeZone={timeZone} onPay={() => setPayingId(c.id)} />)}</ul>
                  <div className="flex flex-col gap-3 border-t border-[var(--shapeiro-border)] p-4">
                    {data.open.length > 1 && <p className="flex justify-between text-[14px] font-medium text-[var(--shapeiro-ink)]"><span>{copy.total}</span><span className="tabular-nums">{formatCents(total)}</span></p>}
                    <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{data.pixReceiverName ? copy.howToPayPix : copy.howToPay}</p>
                    {phone && (
                      <a href={whatsappLink(phone, fillTemplate(copy.payMessage, { name: profile.fullName, value: formatCents(total) }))} target="_blank" rel="noreferrer" data-testid="account-pay-whatsapp"
                        className={`inline-flex h-11 items-center justify-center rounded-full px-5 text-[14px] font-medium ${data.pixReceiverName
                          ? 'border border-[var(--shapeiro-border-strong)] text-[var(--shapeiro-ink)]' : 'bg-[var(--shapeiro-brand-primary)] text-[var(--shapeiro-on-brand)]'}`}>{copy.payWhatsapp}</a>
                    )}
                  </div>
                </>
              )}
            </InnerCard>
          </section>

          {data.paid.length > 0 && (
            <section className="flex flex-col gap-2">
              <MemberHeading>{copy.paid}</MemberHeading>
              <InnerCard padding="none">
                <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]">
                  {data.paid.map((c) => (
                    <li key={c.id} className="flex items-start justify-between gap-3 px-4 py-3" data-testid="account-paid-charge">
                      <div className="min-w-0">
                        <p className="text-[14px] leading-snug text-[var(--shapeiro-ink)]">{c.description}</p>
                        <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">
                          {[fillTemplate(copy.paidOn, { date: isoToBrDate(c.paidAt, profile?.academy.timezone) }), c.method ? ptBR.ops.payment[c.method] : null].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <span className="shrink-0 text-[14px] tabular-nums text-[var(--shapeiro-ink-soft)]">{formatCents(c.amountCents)}</span>
                    </li>
                  ))}
                </ul>
              </InnerCard>
            </section>
          )}
        </>
      )}

      {paying && data?.pixReceiverName && (
        <MemberPixDrawer key={paying.id} charge={paying} receiverName={data.pixReceiverName} academyPhone={phone} memberName={profile?.fullName ?? ''} timeZone={timeZone}
          onClose={() => setPayingId(null)} onAccount={(account) => resource.setData(account)} />
      )}

      <section className="flex flex-col gap-2">
        <MemberHeading>{copy.settings}</MemberHeading>
        <InnerCard className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[14px] text-[var(--shapeiro-ink)]">{copy.theme}</span><ThemeSwitch />
          </div>
          <InstallButton variant="row" />
          <div className="border-t border-[var(--shapeiro-border)] pt-4"><PasswordForm /></div>
          <p className="border-t border-[var(--shapeiro-border)] pt-4 text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.wrongData}</p>
        </InnerCard>
        <Button className="mt-1 h-12 w-full text-[14px]" leftIcon={<LogOutIcon size={16} />} onClick={() => void logout()} data-testid="member-logout">{ptBR.memberApp.logout}</Button>
      </section>
    </>
  );
}
