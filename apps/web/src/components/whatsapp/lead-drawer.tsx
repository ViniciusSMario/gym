'use client';

import { useCallback, useState, type FormEvent } from 'react';
import { LEAD_SOURCES, LEAD_STAGES, LOST_REASONS, type Lead, type LeadSource, type LeadStage } from '@shapeiro/contracts';
import { Button, ConfirmDialog, Drawer, Input, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { leadsApi, whatsappApi } from '../../lib/api-crm';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { formatPhone } from '../../lib/ops-format';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { textareaClass } from './parts';

const copy = ptBR.crm.funnel.form;
/** datetime-local trabalha na hora do computador da recepção, que é a hora da academia. */
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function LeadDrawer({ lead, initialStage, preset, onClose, onSaved, onRemoved }: {
  lead: Lead | null; initialStage?: LeadStage; preset?: { name: string; phone: string; source: LeadSource };
  onClose: () => void; onSaved: (lead: Lead) => void; onRemoved?: () => void;
}) {
  const [name, setName] = useState(lead?.name ?? preset?.name ?? '');
  const [phone, setPhone] = useState(formatPhone(lead?.phone ?? preset?.phone) || '');
  const [source, setSource] = useState<LeadSource>(lead?.source ?? preset?.source ?? 'WALK_IN');
  const [stage, setStage] = useState<LeadStage>(initialStage ?? lead?.stage ?? 'NEW');
  const [interest, setInterest] = useState(lead?.interest ?? '');
  const [notes, setNotes] = useState(lead?.notes ?? '');
  const [trialAt, setTrialAt] = useState(toLocalInput(lead?.trialAt ?? null));
  const [lostReason, setLostReason] = useState<string>(lead?.lostReason ?? LOST_REASONS[0]);
  const [assigned, setAssigned] = useState(lead?.assigned?.id ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<FieldErrors>({});
  const [removing, setRemoving] = useState(false);
  const teamLoader = useCallback((signal?: AbortSignal) => whatsappApi.team(signal), []);
  const team = useApiResource(teamLoader, []);
  const won = lead?.stage === 'WON';

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setPending(true); setError(null); setFields({});
    const base = { name, phone: phone.trim() || null, source, interest: interest.trim() || null, notes: notes.trim() || null, trialAt: trialAt ? new Date(trialAt).toISOString() : null, assignedUserId: assigned || null };
    try {
      onSaved(lead ? await leadsApi.update(lead.id, { ...base, ...(won || stage === 'WON' ? {} : { stage, ...(stage === 'LOST' ? { lostReason } : {}) }) }) : await leadsApi.create(base));
    } catch (err) { const f = apiErrorFeedback(err); setError(f.message); setFields(f.fieldErrors); } finally { setPending(false); }
  };
  const remove = async () => {
    if (!lead) return;
    setPending(true);
    try { await leadsApi.remove(lead.id); onRemoved?.(); } catch (err) { setError(apiErrorFeedback(err).message); setRemoving(false); } finally { setPending(false); }
  };
  return (
    <>
      <Drawer open title={lead ? lead.name : copy.createTitle} closeLabel={ptBR.common.close} onClose={onClose} footer={
        <>
          {lead && !won && <Button variant="ghost" className="mr-auto" onClick={() => setRemoving(true)}>{copy.remove}</Button>}
          <Button variant="secondary" onClick={onClose}>{ptBR.common.cancel}</Button>
          <Button variant="primary" type="submit" form="lead-form" loading={pending} data-testid="lead-save">{lead ? copy.save : copy.create}</Button>
        </>
      }>
        <form id="lead-form" className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
          {error && <FormAlert message={error} />}
          <Input label={copy.name} value={name} maxLength={160} error={fields.name} onChange={(e) => setName(e.target.value)} data-testid="lead-name" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input label={copy.phone} type="tel" value={phone} maxLength={20} error={fields.phone} onChange={(e) => setPhone(e.target.value)} data-testid="lead-phone" />
            <Select label={copy.source} value={source} onChange={(e) => setSource(e.target.value as LeadSource)}>{LEAD_SOURCES.map((s) => <option key={s} value={s}>{ptBR.crm.source[s]}</option>)}</Select>
          </div>
          <Input label={copy.interest} placeholder={copy.interestPlaceholder} value={interest} maxLength={120} onChange={(e) => setInterest(e.target.value)} />
          {lead && !won && (
            <Select label={copy.stage} hint={copy.wonHint} value={stage} onChange={(e) => setStage(e.target.value as LeadStage)} data-testid="lead-stage">
              {LEAD_STAGES.filter((s) => s !== 'WON').map((s) => <option key={s} value={s}>{ptBR.crm.stage[s]}</option>)}
            </Select>
          )}
          {stage === 'LOST' && (
            <Select label={copy.lostReason} value={lostReason} onChange={(e) => setLostReason(e.target.value)} data-testid="lead-lost-reason">
              {[...new Set([lostReason, ...LOST_REASONS])].map((r) => <option key={r} value={r}>{r}</option>)}
            </Select>
          )}
          <Input label={copy.trialAt} type="datetime-local" value={trialAt} error={fields.trialAt} onChange={(e) => setTrialAt(e.target.value)} data-testid="lead-trial" />
          <Select label={copy.assigned} value={assigned} onChange={(e) => setAssigned(e.target.value)}>
            <option value="">{ptBR.crm.context.nobody}</option>
            {(team.data ?? (lead?.assigned ? [lead.assigned] : [])).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{copy.notes}</span>
            <textarea rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} className={textareaClass} />
          </label>
        </form>
      </Drawer>
      <ConfirmDialog open={removing} tone="danger" title={fillTemplate(copy.removeTitle, { name: lead?.name ?? '' })} description={copy.removeText} confirmLabel={copy.remove} loading={pending}
        onConfirm={() => void remove()} onCancel={() => setRemoving(false)} />
    </>
  );
}
