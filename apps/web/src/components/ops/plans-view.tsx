'use client';

import { useCallback, useEffect, useState } from 'react';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { CreatePlanInput, Plan, PlanBillingCycle } from '@shapeiro/contracts';
import {
  BandCard, Button, CardArt, CheckIcon, ConfirmDialog, Drawer, EmptyState, Input, PencilIcon, PlusIcon, Select, StatusPill,
  STAT_NUMBER, SlashMark, Switch, TINT_SOFT, TINT_SURFACE, TrashIcon, type MachineName, type StatTint,
} from '@shapeiro/ui';
import { agendaApi } from '../../lib/api-agenda';
import { ptBR } from '../../i18n';
import { plansApi } from '../../lib/api-ops';
import { slugify } from '../../lib/format';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { centsToInput, formatCents, parseMoneyToCents } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard, useAdminShell } from '../admin-shell';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { FormAlert } from '../admin/form-alert';
import { useSession } from '../session-provider';

const copy = ptBR.ops.plans;
const CYCLES: PlanBillingCycle[] = ['MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL', 'WEEKLY', 'DAILY', 'ONE_TIME', 'CREDITS'];

const PLAN_TINTS: StatTint[] = ['dark', 'brand', 'sand', 'plain'];
const CYCLE_ART: Record<PlanBillingCycle, MachineName> = {
  DAILY: 'stopwatch', MONTHLY: 'dumbbell', QUARTERLY: 'kettlebell', SEMIANNUAL: 'benchPress', ANNUAL: 'plate', WEEKLY: 'jumpRope', ONE_TIME: 'stopwatch', CREDITS: 'box',
};

/** Plano como cartão de vitrine: preço grande, o que inclui e o objeto de academia do ciclo. */
function PlanCard({ plan: p, tint, modalityNames, onEdit, onRemove }: {
  plan: Plan; tint: StatTint; modalityNames: Map<string, string>; onEdit?: () => void; onRemove?: () => void;
}) {
  const [reais, cents] = formatCents(p.priceCents).split(',');
  const modalities = p.modalityIds.length === 0 ? copy.card.allModalities
    : p.modalityIds.map((id) => modalityNames.get(id)).filter(Boolean).join(', ') || fillTemplate(copy.card.modalityCount, { count: p.modalityIds.length });
  const features = [
    modalities,
    p.enrollmentFeeCents > 0 ? fillTemplate(copy.card.fee, { value: formatCents(p.enrollmentFeeCents) }) : copy.card.noFee,
    p.autoRenew ? copy.card.autoRenew : copy.card.manualRenew,
    p.freezeMaxDays > 0 ? fillTemplate(copy.card.freeze, { days: p.freezeMaxDays }) : null,
    p.maxDependents > 0 ? fillTemplate(copy.card.dependents, { count: p.maxDependents }) : null,
    p.weeklyCheckInLimit ? fillTemplate(copy.card.weekly, { count: p.weeklyCheckInLimit }) : null,
  ].filter((f): f is string => Boolean(f));
  return (
    <li className={`relative isolate flex flex-col overflow-hidden rounded-[26px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] ${p.isActive ? '' : 'opacity-70'}`} data-testid="plan-card">
      <div className={`relative isolate overflow-hidden px-5 pb-5 pt-4 ${TINT_SURFACE[tint]} ${tint === 'plain' ? 'border-0 border-b' : ''}`}>
        <CardArt name={CYCLE_ART[p.billingCycle]} width={112} lineOpacity={tint === 'dark' ? 0.45 : 0.32} className="-bottom-5 -right-3" />
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[11px] font-semibold uppercase tracking-[0.08em] ${TINT_SOFT[tint]}`}>
            {ptBR.ops.billingCycle[p.billingCycle]}
          </span>
          {!p.isActive ? <StatusPill tone="warning">{ptBR.common.inactive}</StatusPill> : <SlashMark />}
        </div>
        <h3 className="mt-3 font-sans text-[17px] font-semibold tracking-[-0.01em]">{p.name}</h3>
        <p className="mt-1 flex items-baseline gap-0.5">
          <span className={`${STAT_NUMBER} text-[46px]`}>{reais}</span>
          <span className={`${STAT_NUMBER} text-[22px]`}>,{cents}</span>
          <span className={`ml-1.5 text-[13px] ${TINT_SOFT[tint]}`}>{copy.card.per[p.billingCycle]}</span>
        </p>
      </div>
      <ul className="flex flex-1 flex-col gap-2 px-5 py-4 text-[13px] text-[var(--shapeiro-ink-soft)]">
        {features.map((f) => (
          <li key={f} className="flex items-start gap-2">
            <CheckIcon size={14} className="mt-0.5 shrink-0 text-[var(--shapeiro-positive)]" /> <span>{f}</span>
          </li>
        ))}
      </ul>
      {(onEdit || onRemove) && (
        <div className="flex justify-end gap-1.5 border-t border-[var(--shapeiro-border)] px-3 py-2">
          {onEdit && <Button variant="ghost" size="sm" leftIcon={<PencilIcon size={14} />} onClick={onEdit} aria-label={`${copy.edit}: ${p.name}`}>{copy.edit}</Button>}
          {onRemove && <Button variant="ghost" size="sm" leftIcon={<TrashIcon size={14} />} onClick={onRemove} aria-label={`${copy.remove}: ${p.name}`}>{copy.remove}</Button>}
        </div>
      )}
    </li>
  );
}

export function PlansView() {
  const { user } = useSession();
  const { refreshTick } = useAdminShell();
  const canRead = hasPermission(user, PERMISSIONS.PLANS_READ);
  const canWrite = hasPermission(user, PERMISSIONS.PLANS_WRITE);
  const canDelete = hasPermission(user, PERMISSIONS.PLANS_DELETE);
  const loader = useCallback((signal?: AbortSignal) => plansApi.list({ includeInactive: true }, signal), []);
  const plans = useApiResource(loader, [refreshTick], canRead);
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const [removing, setRemoving] = useState<Plan | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removePending, setRemovePending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const modalitiesLoader = useCallback((signal?: AbortSignal) => agendaApi.modalities(signal), []);
  const modalities = useApiResource(modalitiesLoader, [], canRead && hasPermission(user, PERMISSIONS.SCHEDULE_READ));
  const modalityNames = new Map((modalities.data ?? []).map((m) => [m.id, m.name]));

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.PLANS_READ} />;
  const newButton = canWrite ? (
    <Button variant="primary" leftIcon={<PlusIcon size={15} />} onClick={() => setEditing('new')} data-testid="open-create-plan">{copy.newPlan}</Button>
  ) : null;

  return (
    <>
      <AdminPageHeader title={copy.title} actions={newButton} />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      {plans.loading && !plans.data ? (
        <AdminLoadingState variant="table" />
      ) : plans.error ? (
        <AdminErrorState error={plans.error} onRetry={() => void plans.reload()} />
      ) : !plans.data?.length ? (
        <BandCard><EmptyState title={copy.emptyTitle} description={copy.emptyDescription} art="plate"
          action={canWrite ? <Button variant="primary" leftIcon={<PlusIcon size={15} />} onClick={() => setEditing('new')} data-testid="open-create-plan-empty">{copy.newPlan}</Button> : null} /></BandCard>
      ) : (
        <BandCard>
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="plans-table">
            {plans.data.map((p, i) => (
              <PlanCard key={p.id} plan={p} tint={PLAN_TINTS[i % PLAN_TINTS.length]!} modalityNames={modalityNames}
                onEdit={canWrite ? () => setEditing(p) : undefined}
                onRemove={canDelete ? () => { setRemoveError(null); setRemoving(p); } : undefined} />
            ))}
          </ul>
        </BandCard>
      )}

      <PlanFormDrawer
        plan={editing === 'new' ? null : editing}
        open={editing !== null && canWrite}
        onClose={() => setEditing(null)}
        onSaved={(mode) => { setEditing(null); setNotice(mode === 'create' ? copy.created : copy.updated); void plans.reload(); }}
      />
      <ConfirmDialog
        open={removing !== null}
        title={fillTemplate(copy.removeTitle, { name: removing?.name ?? '' })}
        description={copy.removeDescription}
        confirmLabel={copy.remove}
        cancelLabel={ptBR.common.cancel}
        tone="danger"
        loading={removePending}
        error={removeError}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          setRemovePending(true);
          plansApi.remove(removing.id)
            .then(() => { setRemoving(null); setNotice(copy.removed); return plans.reload(); })
            .catch((err) => setRemoveError(apiErrorFeedback(err).message))
            .finally(() => setRemovePending(false));
        }}
      />
    </>
  );
}

type PlanForm = {
  name: string; slug: string; description: string; billingCycle: PlanBillingCycle; durationDays: string;
  price: string; fee: string; unitId: string; maxDependents: string; freezeMaxDays: string;
  allUnitsAccess: boolean; autoRenew: boolean; isActive: boolean;
};

function toForm(plan: Plan | null): PlanForm {
  return {
    name: plan?.name ?? '', slug: plan?.slug ?? '', description: plan?.description ?? '',
    billingCycle: plan?.billingCycle ?? 'MONTHLY', durationDays: plan?.durationDays ? String(plan.durationDays) : '',
    price: plan ? centsToInput(plan.priceCents) : '', fee: plan ? centsToInput(plan.enrollmentFeeCents) : '',
    unitId: plan?.unitId ?? '', maxDependents: String(plan?.maxDependents ?? 0), freezeMaxDays: String(plan?.freezeMaxDays ?? 0),
    allUnitsAccess: plan?.allUnitsAccess ?? false, autoRenew: plan?.autoRenew ?? true, isActive: plan?.isActive ?? true,
  };
}

function PlanFormDrawer({ plan, open, onClose, onSaved }: {
  plan: Plan | null; open: boolean; onClose: () => void; onSaved: (mode: 'create' | 'edit') => void;
}) {
  const f = copy.form;
  const [form, setForm] = useState<PlanForm>(toForm(plan));
  const [slugTouched, setSlugTouched] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) { setForm(toForm(plan)); setSlugTouched(Boolean(plan)); setErrors({}); setMessage(null); }
  }, [open, plan]);

  const set = <K extends keyof PlanForm>(key: K, value: PlanForm[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const save = async () => {
    const priceCents = parseMoneyToCents(form.price);
    const feeCents = parseMoneyToCents(form.fee);
    const next: FieldErrors = {};
    if (priceCents === null || form.price.trim() === '') next.priceCents = ptBR.validation.invalid;
    if (feeCents === null) next.enrollmentFeeCents = ptBR.validation.invalid;
    if (Object.keys(next).length) { setErrors(next); return; }
    const input: CreatePlanInput = {
      name: form.name.trim(), slug: form.slug.trim(), description: form.description.trim() || null,
      billingCycle: form.billingCycle,
      durationDays: form.durationDays.trim() ? Number(form.durationDays) : null,
      priceCents: priceCents!, enrollmentFeeCents: feeCents!, unitId: form.unitId || null,
      maxDependents: Number(form.maxDependents) || 0, freezeMaxDays: Number(form.freezeMaxDays) || 0,
      allUnitsAccess: form.allUnitsAccess, autoRenew: form.autoRenew,
    };
    setPending(true); setMessage(null); setErrors({});
    try {
      if (plan) await plansApi.update(plan.id, { ...input, isActive: form.isActive });
      else await plansApi.create(input);
      onSaved(plan ? 'edit' : 'create');
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setMessage(feedback.message); setErrors(feedback.fieldErrors);
    } finally {
      setPending(false);
    }
  };

  const needsDuration = form.billingCycle === 'ONE_TIME' || form.billingCycle === 'CREDITS';
  // diária vale só o dia: sem dependente, sem congelamento e sem renovação (o servidor também força)
  const isDaily = form.billingCycle === 'DAILY';

  return (
    <Drawer
      open={open}
      title={plan ? f.editTitle : f.createTitle}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={pending}>{ptBR.common.cancel}</Button>
          <Button variant="primary" loading={pending} onClick={() => void save()} data-testid="plan-form-submit">{pending ? f.saving : f.save}</Button>
        </div>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {message && <FormAlert message={message} />}
        <Input label={f.name} name="name" value={form.name} error={errors.name}
          onChange={(e) => { set('name', e.target.value); if (!slugTouched) set('slug', slugify(e.target.value)); }} />
        <Input label={f.slug} name="slug" value={form.slug} error={errors.slug} onChange={(e) => { setSlugTouched(true); set('slug', e.target.value); }} />
        <Input label={f.description} name="description" value={form.description} onChange={(e) => set('description', e.target.value)} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select label={f.cycle} value={form.billingCycle} onChange={(e) => set('billingCycle', e.target.value as PlanBillingCycle)}>
            {CYCLES.map((c) => <option key={c} value={c}>{ptBR.ops.billingCycle[c]}</option>)}
          </Select>
          {needsDuration && (
            <Input label={f.durationDays} inputMode="numeric" value={form.durationDays} onChange={(e) => set('durationDays', e.target.value)} error={errors.durationDays} />
          )}
          <Input label={f.price} name="price" inputMode="decimal" placeholder="0,00" value={form.price} onChange={(e) => set('price', e.target.value)} error={errors.priceCents} />
          <Input label={f.fee} name="fee" inputMode="decimal" placeholder="0,00" value={form.fee} onChange={(e) => set('fee', e.target.value)} error={errors.enrollmentFeeCents} />
          {!isDaily && (
            <>
              <Input label={f.maxDependents} inputMode="numeric" value={form.maxDependents} onChange={(e) => set('maxDependents', e.target.value)} />
              <Input label={f.freezeMaxDays} inputMode="numeric" value={form.freezeMaxDays} onChange={(e) => set('freezeMaxDays', e.target.value)} />
            </>
          )}
        </div>
        <div className="flex flex-col gap-3">
          {isDaily ? <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{f.dailyHint}</p>
            : <SwitchRow label={f.autoRenew} checked={form.autoRenew} onCheckedChange={(v) => set('autoRenew', v)} />}
          {plan && <SwitchRow label={ptBR.common.active} checked={form.isActive} onCheckedChange={(v) => set('isActive', v)} />}
        </div>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Drawer>
  );
}

function SwitchRow({ label, checked, onCheckedChange }: { label: string; checked: boolean; onCheckedChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[14px] text-[var(--shapeiro-ink)]">
      <span>{label}</span>
      <Switch label={label} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}
