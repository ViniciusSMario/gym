'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { CreateMemberInput, Member, MemberDuplicateResponse } from '@shapeiro/contracts';
import { Button, Drawer, Input } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { businessRulesApi, membersApi } from '../../lib/api-ops';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { onlyDigits, todayIn } from '../../lib/ops-format';
import { FormAlert } from '../admin/form-alert';
import { useSession } from '../session-provider';

const copy = ptBR.ops.memberForm;

type FormState = {
  fullName: string; socialName: string; phone: string; email: string; documentNumber: string; birthDate: string;
  primaryUnitId: string; legalGuardianName: string; legalGuardianPhone: string;
  emergencyContactName: string; emergencyContactPhone: string; notes: string;
};

function fromMember(member: Member | null, unitId: string | null): FormState {
  return {
    fullName: member?.fullName ?? '', socialName: member?.socialName ?? '', phone: member?.phone ?? '',
    email: member?.email ?? '', documentNumber: member?.documentNumber ?? '', birthDate: member?.birthDate ?? '',
    primaryUnitId: member?.primaryUnitId ?? unitId ?? '', legalGuardianName: member?.legalGuardianName ?? '',
    legalGuardianPhone: member?.legalGuardianPhone ?? '', emergencyContactName: member?.emergencyContactName ?? '',
    emergencyContactPhone: member?.emergencyContactPhone ?? '', notes: member?.notes ?? '',
  };
}

const orNull = (value: string) => (value.trim() === '' ? null : value.trim());

export function MemberFormDrawer({
  open, member, holder, initialName, prefill, onUseExisting, onClose, onSaved, inline = false, submitLabel, onSavedWithoutPlan,
}: {
  open: boolean;
  /** Com aluno, edita; sem aluno, cadastra. */
  member?: Member | null;
  /** Cadastro de dependente a partir da ficha do titular. */
  holder?: { id: string; fullName: string } | null;
  /** Nome já digitado na busca (matrícula de aluno novo). */
  initialName?: string;
  /** Interessado do funil: nome e telefone já conhecidos. */
  prefill?: { fullName: string; phone: string | null };
  /** Na matrícula, o cadastro parecido vira "matricular este" em vez de abrir a ficha. */
  onUseExisting?: (memberId: string) => void;
  onClose: () => void;
  onSaved: (member: Member) => void;
  /** Formulário direto na página (cadastro do aluno novo), sem gaveta. */
  inline?: boolean;
  submitLabel?: string;
  /** No cadastro do aluno novo: salva e termina sem plano (aula experimental, dependente). */
  onSavedWithoutPlan?: (member: Member) => void;
}) {
  const { user, activeUnitId } = useSession();
  const [form, setForm] = useState<FormState>(() => fromMember(member ?? null, activeUnitId));
  const [required, setRequired] = useState<string[]>(['fullName', 'phone']);
  const [minorAge, setMinorAge] = useState(18);
  const [guardianRequired, setGuardianRequired] = useState(true);
  const [suggestDuplicates, setSuggestDuplicates] = useState(true);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [duplicates, setDuplicates] = useState<MemberDuplicateResponse['items'] | null>(null);

  useEffect(() => {
    if (!open) return;
    setForm({ ...fromMember(member ?? null, activeUnitId), ...(!member && initialName ? { fullName: initialName } : {}), ...(!member && prefill ? { fullName: prefill.fullName, phone: prefill.phone ?? '' } : {}) });
    setErrors({}); setMessage(null); setDuplicates(null);
    const controller = new AbortController();
    businessRulesApi.view(controller.signal).then((view) => {
      setRequired(view.values.requiredMemberFields);
      setMinorAge(view.values.minorAgeYears);
      setGuardianRequired(view.values.requireGuardianForMinors);
      setSuggestDuplicates(view.values.suggestPossibleDuplicateMembers);
    }).catch(() => undefined);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nome e telefone só preenchem ao abrir
  }, [open, member, activeUnitId]);

  const isMinor = useMemo(() => {
    if (!form.birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(form.birthDate)) return false;
    const today = todayIn(user?.organization.timezone);
    const [by, bm, bd] = form.birthDate.split('-').map(Number);
    const [ty, tm, td] = today.split('-').map(Number);
    let age = ty! - by!;
    if (tm! < bm! || (tm === bm && td! < bd!)) age -= 1;
    return age < minorAge;
  }, [form.birthDate, minorAge, user?.organization.timezone]);

  const set = (key: keyof FormState) => (event: { target: { value: string } }) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const label = (key: string, text: string) => (required.includes(key) ? `${text} *` : text);

  const buildInput = (): CreateMemberInput => ({
    fullName: form.fullName.trim(),
    socialName: orNull(form.socialName),
    phone: orNull(form.phone),
    email: orNull(form.email)?.toLowerCase() ?? null,
    documentNumber: form.documentNumber.trim() ? onlyDigits(form.documentNumber) : null,
    birthDate: orNull(form.birthDate),
    primaryUnitId: orNull(form.primaryUnitId),
    legalGuardianName: orNull(form.legalGuardianName),
    legalGuardianPhone: orNull(form.legalGuardianPhone),
    emergencyContactName: orNull(form.emergencyContactName),
    emergencyContactPhone: orNull(form.emergencyContactPhone),
    notes: orNull(form.notes),
    ...(holder && !member ? { holderMemberId: holder.id } : {}),
  });

  const save = async (skipDuplicateCheck: boolean, withoutPlan = false) => {
    setPending(true); setMessage(null); setErrors({});
    try {
      const input = buildInput();
      if (!skipDuplicateCheck && suggestDuplicates) {
        const found = await membersApi.duplicates({
          documentNumber: input.documentNumber ?? undefined, phone: input.phone ?? undefined,
          email: input.email ?? undefined, excludeMemberId: member?.id,
        });
        if (found.items.length > 0) {
          setDuplicates(found.items);
          return;
        }
      }
      const saved = member ? await membersApi.update(member.id, input) : await membersApi.create(input);
      if (withoutPlan && onSavedWithoutPlan) onSavedWithoutPlan(saved); else onSaved(saved);
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setMessage(feedback.message);
      setErrors(feedback.fieldErrors);
    } finally {
      setPending(false);
    }
  };

  const footer = (
    <div className="flex flex-wrap justify-end gap-2">
      {inline ? (
        <>
          <Button variant="ghost" className="mr-auto" onClick={onClose} disabled={pending} data-testid="member-form-cancel">{ptBR.common.cancel}</Button>
          {onSavedWithoutPlan && (
            <Button variant="secondary" onClick={() => void save(false, true)} disabled={pending} data-testid="member-save-without-plan">
              {copy.saveWithoutPlan}
            </Button>
          )}
        </>
      ) : (
        <Button variant="secondary" onClick={onClose} disabled={pending}>{ptBR.common.cancel}</Button>
      )}
      <Button variant="primary" loading={pending} onClick={() => void save(false)} data-testid="member-form-submit">
        {pending ? copy.saving : submitLabel ?? copy.save}
      </Button>
    </div>
  );

  const body = (
      <form className="flex flex-col gap-4" data-testid="member-form" onSubmit={(event) => { event.preventDefault(); void save(false); }}>
        {message && <FormAlert message={message} />}

        {duplicates && (
          <div role="alert" className="flex flex-col gap-3 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-warning-bg)] p-4">
            <div>
              <p className="font-medium text-[var(--shapeiro-warning)]">{copy.duplicatesTitle}</p>
              <p className="mt-1 text-[13px] text-[var(--shapeiro-ink-soft)]">{copy.duplicatesDescription}</p>
            </div>
            <ul className="flex flex-col gap-2">
              {duplicates.map((dup) => (
                <li key={dup.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <span>
                    <span className="font-medium text-[var(--shapeiro-ink)]">{dup.fullName}</span>
                    <span className="text-[var(--shapeiro-ink-muted)]"> · {dup.matchedOn.map((m) => copy.matchedOn[m]).join(', ')}</span>
                  </span>
                  {onUseExisting ? (
                    <Button size="sm" variant="primary" onClick={() => onUseExisting(dup.id)} data-testid="member-use-existing">
                      {ptBR.ops.sell.useExisting}
                    </Button>
                  ) : (
                    <Link href={`/admin/alunos/${dup.id}`} className="font-medium text-[var(--shapeiro-ink)] underline underline-offset-2">
                      {copy.openExisting}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
            <div>
              <Button variant="secondary" size="sm" onClick={() => void save(true)} disabled={pending} data-testid="member-save-anyway">
                {copy.saveAnyway}
              </Button>
            </div>
          </div>
        )}

        <Input label={label('fullName', copy.fullName)} name="fullName" value={form.fullName} onChange={set('fullName')} error={errors.fullName} autoComplete="off" />
        <Input label={copy.socialName} name="socialName" value={form.socialName} onChange={set('socialName')} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label={label('phone', copy.phone)} name="phone" inputMode="tel" value={form.phone} onChange={set('phone')} error={errors.phone} />
          <Input label={label('email', copy.email)} name="email" type="email" value={form.email} onChange={set('email')} error={errors.email} />
          <Input label={label('documentNumber', copy.documentNumber)} name="documentNumber" inputMode="numeric" value={form.documentNumber} onChange={set('documentNumber')} error={errors.documentNumber} />
          <Input label={label('birthDate', copy.birthDate)} name="birthDate" type="date" value={form.birthDate} onChange={set('birthDate')} error={errors.birthDate} />
        </div>
        {(isMinor || form.legalGuardianName) && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label={isMinor && guardianRequired ? `${copy.guardianName} *` : copy.guardianName}
              name="legalGuardianName" value={form.legalGuardianName} onChange={set('legalGuardianName')}
              error={errors.legalGuardianName}
              hint={isMinor ? fillTemplate(copy.guardianHint, { age: minorAge }) : undefined}
            />
            <Input label={copy.guardianPhone} name="legalGuardianPhone" inputMode="tel" value={form.legalGuardianPhone} onChange={set('legalGuardianPhone')} />
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label={copy.emergencyName} name="emergencyContactName" value={form.emergencyContactName} onChange={set('emergencyContactName')} />
          <Input label={copy.emergencyPhone} name="emergencyContactPhone" inputMode="tel" value={form.emergencyContactPhone} onChange={set('emergencyContactPhone')} />
        </div>
        <Input label={copy.notes} name="notes" value={form.notes} onChange={set('notes')} />
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
  );

  if (inline) {
    return (
      <div className="flex flex-col gap-5">
        {body}
        <div className="border-t border-[var(--shapeiro-border)] pt-4">{footer}</div>
      </div>
    );
  }

  return (
    <Drawer
      open={open}
      title={member ? copy.editTitle : copy.createTitle}
      subtitle={holder && !member ? `${copy.holder}: ${holder.fullName}` : undefined}
      onClose={onClose}
      footer={footer}
    >
      {body}
    </Drawer>
  );
}
