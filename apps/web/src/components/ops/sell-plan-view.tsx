'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { MemberDetail, Plan, SellPlanInput, SellPlanResponse } from '@shapeiro/contracts';
import { BandCard, Button, CheckIcon, EmptyState, InnerCard, Input, Select, StatusPill, TicketIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { leadsApi } from '../../lib/api-crm';
import { businessRulesApi, membersApi, plansApi, subscriptionsApi } from '../../lib/api-ops';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { formatCents, formatPhone, parseMoneyToCents, todayIn } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied } from '../admin/page-states';
import { FormAlert } from '../admin/form-alert';
import { useSession } from '../session-provider';
import { MemberFormDrawer } from './member-form-drawer';

const copy = ptBR.ops.sell;
type PaymentMethod = SellPlanInput['paymentMethod'];
const PAYMENT_METHODS: PaymentMethod[] = ['PIX', 'CASH', 'CARD', 'BANK_TRANSFER', 'OTHER'];

function ageOn(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  let age = ty! - by!;
  if (tm! < bm! || (tm === bm && td! < bd!)) age -= 1;
  return age;
}

export function SellPlanView({ memberId }: { memberId?: string } = {}) {
  const router = useRouter();
  const params = useSearchParams();
  const { user, activeUnitId } = useSession();
  const canSell = hasPermission(user, PERMISSIONS.SUBSCRIPTIONS_WRITE);
  const canApprove = hasPermission(user, PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE);
  const canReceive = hasPermission(user, PERMISSIONS.FINANCE_WRITE);
  // aluno já cadastrado (renovar ou trocar plano pela ficha); sem ele, é aluno novo
  const presetMemberId = memberId ?? params.get('aluno');
  const previousSubscriptionId = params.get('anterior');
  // Veio do funil: o cadastro já abre com nome e telefone do interessado
  const leadId = presetMemberId ? null : params.get('interessado');
  const leadLoader = useCallback((signal?: AbortSignal) => leadsApi.get(leadId!, signal), [leadId]);
  const lead = useApiResource(leadLoader, [leadId], Boolean(leadId));

  const [step, setStep] = useState(0);
  const [member, setMember] = useState<MemberDetail | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [payment, setPayment] = useState<PaymentMethod>('PIX');
  const [discount, setDiscount] = useState('');
  const [feeDiscount, setFeeDiscount] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [receiveNow, setReceiveNow] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<SellPlanResponse | null>(null);

  const rulesLoader = useCallback((signal?: AbortSignal) => businessRulesApi.view(signal), []);
  const rules = useApiResource(rulesLoader, [], canSell);
  const plansLoader = useCallback((signal?: AbortSignal) => plansApi.list({ unitId: activeUnitId }, signal), [activeUnitId]);
  const plans = useApiResource(plansLoader, [activeUnitId], canSell && Boolean(activeUnitId));

  const pickMember = useCallback(async (id: string) => {
    setError(null);
    try {
      const detail = await membersApi.detail(id);
      setMember(detail);
      setStep(1);
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    }
  }, []);

  useEffect(() => {
    if (presetMemberId) void pickMember(presetMemberId);
  }, [presetMemberId, pickMember]);

  const today = todayIn(user?.accessibleUnits.find((u) => u.id === activeUnitId)?.timezone ?? user?.organization.timezone);
  const minorGuardian = useMemo(() => {
    const values = rules.data?.values;
    const m = member?.member;
    if (!values?.requireGuardianForMinors || !m?.birthDate) return null;
    return ageOn(m.birthDate, today) < values.minorAgeYears ? (m.legalGuardianName ?? '') : null;
  }, [rules.data, member, today]);

  const discountCents = parseMoneyToCents(discount);
  const feeDiscountCents = parseMoneyToCents(feeDiscount);
  const base = plan ? plan.priceCents + plan.enrollmentFeeCents : 0;
  const totalDiscount = (discountCents ?? 0) + (feeDiscountCents ?? 0);
  const percent = base > 0 ? (totalDiscount / base) * 100 : 0;
  const limit = rules.data?.values.receptionMaxDiscountPercent ?? 0;
  const willBePending = totalDiscount > 0 && percent > limit + 1e-9 && !canApprove;
  const totalToday = plan ? plan.priceCents - (discountCents ?? 0) + plan.enrollmentFeeCents - (feeDiscountCents ?? 0) : 0;

  if (!canSell) return <AdminAccessDenied permission={PERMISSIONS.SUBSCRIPTIONS_WRITE} />;

  const paymentValid = discountCents !== null && feeDiscountCents !== null
    && (!plan || ((discountCents ?? 0) <= plan.priceCents && (feeDiscountCents ?? 0) <= plan.enrollmentFeeCents))
    && (totalDiscount === 0 || discountReason.trim().length > 0);

  const confirm = async () => {
    if (!member || !plan || !activeUnitId) return;
    setPending(true); setError(null);
    try {
      const sale = await subscriptionsApi.sell({
        unitId: activeUnitId, memberId: member.member.id, planId: plan.id, paymentMethod: payment,
        receivePayment: canReceive && receiveNow && !willBePending,
        ...(previousSubscriptionId ? { previousSubscriptionId } : {}),
        ...(discountCents ? { discountCents } : {}),
        ...(feeDiscountCents ? { enrollmentFeeDiscountCents: feeDiscountCents } : {}),
        ...(totalDiscount > 0 ? { discountReason: discountReason.trim() } : {}),
      });
      setResult(sale);
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };

  if (result && member) {
    const pendingSale = result.discount.status === 'PENDING';
    return (
      <>
        <AdminPageHeader title={copy.doneTitle} />
        <BandCard>
          <InnerCard className="shapeiro-anim-pop flex flex-col items-start gap-4" data-testid="sell-done">
            {!pendingSale && (
              <span aria-hidden="true" className="grid h-14 w-14 place-items-center rounded-full bg-[var(--shapeiro-brand-primary)] text-[var(--shapeiro-on-brand)]">
                <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                  <path className="shapeiro-anim-draw" pathLength={1} d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </span>
            )}
            <StatusPill tone={pendingSale ? 'warning' : 'positive'}>
              {ptBR.ops.subscriptionStatus[result.subscription.status]}
            </StatusPill>
            <p className="text-[15px] text-[var(--shapeiro-ink)]">{pendingSale ? copy.donePending : copy.doneActive}</p>
            {!pendingSale && (
              <p className="text-[14px] text-[var(--shapeiro-ink-soft)]" data-testid="sell-done-payment">
                {result.receivedCents > 0 ? fillTemplate(copy.doneReceived, { amount: formatCents(result.receivedCents) }) : copy.doneOpenCharge}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => router.push(`/admin/alunos/${member.member.id}`)}>{copy.openMember}</Button>
              <Button variant="secondary" onClick={() => router.push('/admin/alunos/novo')}>{copy.newSale}</Button>
            </div>
          </InnerCard>
        </BandCard>
      </>
    );
  }

  return (
    <>
      <AdminPageHeader title={presetMemberId && member ? `${copy.titleExisting} — ${member.member.fullName}` : presetMemberId ? copy.titleExisting : copy.title} />
      <ol className="flex flex-wrap gap-2" aria-label={copy.title}>
        {copy.steps.map((label, index) => (
          <li key={label}
            aria-current={index === step ? 'step' : undefined}
            className="flex items-center gap-2 rounded-full border px-3 py-1.5 text-[13px]"
            style={{
              borderColor: index === step ? 'var(--shapeiro-ink)' : 'var(--shapeiro-border)',
              color: index <= step ? 'var(--shapeiro-ink)' : 'var(--shapeiro-ink-muted)',
              backgroundColor: index === step ? 'var(--shapeiro-card)' : 'transparent',
            }}>
            <span className="grid h-5 w-5 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[11px] font-semibold">
              {index < step ? <CheckIcon size={12} /> : index + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>

      {error && <FormAlert message={error} />}

      <BandCard>
        {step === 0 && !presetMemberId && (!leadId || !lead.loading) && (
          <MemberFormDrawer key={member?.member.id ?? 'new'} open inline member={member?.member ?? null} prefill={lead.data ? { fullName: lead.data.name, phone: formatPhone(lead.data.phone) || null } : undefined} submitLabel={ptBR.ops.memberForm.continueToPlan}
            onClose={() => router.push('/admin/alunos')}
            onUseExisting={(id) => void pickMember(id)}
            onSaved={(saved) => void pickMember(saved.id)}
            onSavedWithoutPlan={(saved) => router.push(`/admin/alunos/${saved.id}`)} />
        )}

        {step > 0 && member && (
          <InnerCard padding="sm" className="flex items-center justify-between gap-3">
            <span className="text-[14px]">
              <span className="text-[var(--shapeiro-ink-muted)]">{copy.member}: </span>
              <span className="font-medium text-[var(--shapeiro-ink)]" data-testid="sell-member-name">{member.member.fullName}</span>
            </span>
          </InnerCard>
        )}

        {step === 1 && (
          plans.data && plans.data.length === 0 ? (
            <EmptyState title={copy.noPlans} description={ptBR.ops.plans.emptyDescription} icon={<TicketIcon size={20} />} />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {(plans.data ?? []).map((p) => (
                <button key={p.id} type="button" onClick={() => { setPlan(p); setStep(2); }} data-testid="sell-plan-option"
                  className="flex flex-col items-start gap-2 rounded-[var(--shapeiro-radius-card)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-5 text-left transition-colors hover:border-[var(--shapeiro-border-strong)]"
                  style={plan?.id === p.id ? { borderColor: 'var(--shapeiro-ink)' } : undefined}>
                  <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{ptBR.ops.billingCycle[p.billingCycle]}</span>
                  <span className="font-display text-[19px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{p.name}</span>
                  <span className="font-display text-[26px] font-medium tabular-nums tracking-[-0.01em] text-[var(--shapeiro-ink)]">
                    {formatCents(p.priceCents)} <span className="text-[13px] font-normal text-[var(--shapeiro-ink-muted)]">{copy.perCycle}</span>
                  </span>
                  <span className="text-[13px] text-[var(--shapeiro-ink-soft)]">
                    {p.enrollmentFeeCents > 0 ? fillTemplate(copy.fee, { fee: formatCents(p.enrollmentFeeCents) }) : copy.noFee}
                  </span>
                </button>
              ))}
            </div>
          )
        )}

        {step === 2 && plan && (
          <div className="flex flex-col gap-4">
            <Select label={copy.paymentMethod} hint={copy.paymentHint} value={payment} onChange={(e) => setPayment(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{ptBR.ops.payment[m]}</option>)}
            </Select>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input label={copy.discount} inputMode="decimal" placeholder="0,00" value={discount} onChange={(e) => setDiscount(e.target.value)}
                error={discountCents === null || (discountCents ?? 0) > plan.priceCents ? ptBR.validation.invalid : undefined} data-testid="sell-discount" />
              {plan.enrollmentFeeCents > 0 && (
                <Input label={copy.feeDiscount} inputMode="decimal" placeholder="0,00" value={feeDiscount} onChange={(e) => setFeeDiscount(e.target.value)}
                  error={feeDiscountCents === null || (feeDiscountCents ?? 0) > plan.enrollmentFeeCents ? ptBR.validation.invalid : undefined} />
              )}
            </div>
            {totalDiscount > 0 && (
              <Input label={`${copy.discountReason} *`} value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} data-testid="sell-discount-reason" />
            )}
            <p className="text-[13px]" style={{ color: willBePending ? 'var(--shapeiro-warning)' : 'var(--shapeiro-ink-muted)' }} data-testid="sell-discount-hint">
              {willBePending
                ? fillTemplate(copy.discountPending, { percent: percent.toFixed(1).replace('.', ',') })
                : fillTemplate(copy.discountLimit, { percent: limit })}
            </p>
          </div>
        )}

        {step === 3 && plan && member && (
          <div className="flex flex-col gap-4">
            <InnerCard className="flex flex-col gap-2 text-[14px]">
              <h2 className="font-display text-[17px] font-semibold tracking-[-0.01em]">{copy.summary}</h2>
              <Row label={copy.plan} value={`${plan.name} · ${ptBR.ops.billingCycle[plan.billingCycle]}`} />
              <Row label={copy.planPrice} value={formatCents(plan.priceCents - (discountCents ?? 0))} />
              {plan.enrollmentFeeCents > 0 && <Row label={copy.feeLabel} value={formatCents(plan.enrollmentFeeCents - (feeDiscountCents ?? 0))} />}
              <Row label={copy.paymentMethod} value={ptBR.ops.payment[payment]} />
              <div className="mt-1 flex items-baseline justify-between border-t border-[var(--shapeiro-border)] pt-3">
                <span className="font-medium">{copy.total}</span>
                <span className="font-display text-[26px] font-medium tabular-nums tracking-[-0.01em]" data-testid="sell-total">{formatCents(totalToday)}</span>
              </div>
              {willBePending && <p className="text-[13px] text-[var(--shapeiro-warning)]">{fillTemplate(copy.discountPending, { percent: percent.toFixed(1).replace('.', ',') })}</p>}
              {canReceive && !willBePending && totalToday > 0 && (
                <label className="mt-1 flex items-start gap-2.5 text-[14px] text-[var(--shapeiro-ink)]">
                  <input type="checkbox" checked={receiveNow} onChange={(e) => setReceiveNow(e.target.checked)} className="mt-0.5 h-4 w-4" data-testid="sell-receive-now" />
                  <span>
                    {fillTemplate(copy.receiveNow, { amount: formatCents(totalToday) })}
                    <span className="block text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.receiveNowHint}</span>
                  </span>
                </label>
              )}
            </InnerCard>
            {minorGuardian !== null && (
              <InnerCard>
                <p className="text-[13px] text-[var(--shapeiro-ink-soft)]">{fillTemplate(copy.signedByMinor, { name: minorGuardian || '—' })}</p>
              </InnerCard>
            )}
          </div>
        )}

        {step > 0 && (
          <div className="flex justify-between gap-2 border-t border-[var(--shapeiro-border)] pt-4">
            <Button variant="secondary" disabled={pending} data-testid="sell-back"
              onClick={() => (step === 1 && presetMemberId ? router.push(`/admin/alunos/${presetMemberId}`) : setStep((s) => s - 1))}>
              {step === 1 && presetMemberId ? ptBR.common.cancel : copy.back}
            </Button>
            {step === 2 && (
              <Button variant="primary" onClick={() => setStep(3)} disabled={!paymentValid} data-testid="sell-next">{copy.next}</Button>
            )}
            {step === 3 && (
              <Button variant="primary" loading={pending} onClick={() => void confirm()} data-testid="sell-confirm">
                {pending ? copy.confirming : copy.confirm}
              </Button>
            )}
          </div>
        )}
      </BandCard>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-[var(--shapeiro-ink-muted)]">{label}</span>
      <span className="tabular-nums text-[var(--shapeiro-ink)]">{value}</span>
    </div>
  );
}
