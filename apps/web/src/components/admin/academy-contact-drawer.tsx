'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { UpdateUnitSchema } from '@shapeiro/contracts';
import type { Unit, UpdateUnitInput } from '@shapeiro/contracts';
import { Button, Drawer, Input, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { unitsApi } from '../../lib/api';
import { apiErrorFeedback, zodFieldErrors } from '../../lib/form-errors';
import type { FieldErrors } from '../../lib/form-errors';
import { FormAlert } from './form-alert';

const copy = ptBR.ops.academy;
const FORM_ID = 'academy-contact-form';
const BRAZIL_TIMEZONES = [
  { value: 'America/Sao_Paulo', label: 'Brasília (America/Sao_Paulo)' },
  { value: 'America/Manaus', label: 'Amazonas (America/Manaus)' },
  { value: 'America/Fortaleza', label: 'Nordeste (America/Fortaleza)' },
  { value: 'America/Recife', label: 'Pernambuco (America/Recife)' },
  { value: 'America/Cuiaba', label: 'Mato Grosso (America/Cuiaba)' },
  { value: 'America/Rio_Branco', label: 'Acre (America/Rio_Branco)' },
];

/** Academia única (ADR-007): endereço, contato e fuso ficam na unidade da academia. */
export function AcademyContactDrawer({ open, unit, onClose, onSaved }: {
  open: boolean; unit: Unit; onClose: () => void; onSaved: (unit: Unit) => void;
}) {
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [instagram, setInstagram] = useState('');
  const [openingHours, setOpeningHours] = useState('');
  const [city, setCity] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [timezone, setTimezone] = useState('America/Sao_Paulo');
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPhone(unit.phone ?? ''); setEmail(unit.email ?? '');
    setAddressLine1(unit.address.addressLine1 ?? ''); setCity(unit.address.city ?? '');
    setNeighborhood(unit.address.neighborhood ?? ''); setPostalCode(unit.address.postalCode ?? '');
    setInstagram(unit.instagram ?? ''); setOpeningHours(unit.openingHours ?? '');
    setStateCode(unit.address.state ?? ''); setTimezone(unit.timezone);
    setFormError(null); setFieldErrors({});
  }, [open, unit]);

  const timezoneOptions = BRAZIL_TIMEZONES.some((tz) => tz.value === timezone)
    ? BRAZIL_TIMEZONES : [{ value: timezone, label: timezone }, ...BRAZIL_TIMEZONES];

  /** Envia só o que mudou, para a auditoria registrar exatamente a alteração. */
  const buildPayload = (): UpdateUnitInput => {
    const orNull = (value: string) => (value.trim() ? value.trim() : null);
    const payload: UpdateUnitInput = {};
    const nextEmail = email.trim() ? email.trim().toLowerCase() : null;
    if (nextEmail !== unit.email) payload.email = nextEmail;
    if (orNull(phone) !== unit.phone) payload.phone = orNull(phone);
    if (timezone !== unit.timezone) payload.timezone = timezone;
    const nextInstagram = instagram.trim() ? instagram.trim().replace(/^@/, '') : null;
    if (nextInstagram !== unit.instagram) payload.instagram = nextInstagram;
    if (orNull(openingHours) !== unit.openingHours) payload.openingHours = orNull(openingHours);
    const nextState = stateCode.trim() ? stateCode.trim().toUpperCase() : null;
    if (orNull(addressLine1) !== unit.address.addressLine1 || orNull(city) !== unit.address.city || nextState !== unit.address.state
      || orNull(neighborhood) !== unit.address.neighborhood || orNull(postalCode) !== unit.address.postalCode) {
      payload.address = {
        addressLine1: orNull(addressLine1), neighborhood: orNull(neighborhood), postalCode: orNull(postalCode),
        city: orNull(city), state: nextState, country: unit.address.country,
      };
    }
    return payload;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null); setFieldErrors({});
    const parsed = UpdateUnitSchema.safeParse(buildPayload());
    if (!parsed.success) {
      setFieldErrors(zodFieldErrors(parsed.error));
      setFormError(ptBR.errors.validationFailed);
      return;
    }
    if (Object.keys(parsed.data).length === 0) { setFormError(copy.noChanges); return; }
    setSubmitting(true);
    try {
      onSaved(await unitsApi.update(unit.id, parsed.data));
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setFormError(feedback.message); setFieldErrors(feedback.fieldErrors);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      open={open}
      title={copy.contactTitle}
      closeLabel={ptBR.common.close}
      onClose={() => { if (!submitting) onClose(); }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>{ptBR.common.cancel}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" loading={submitting} data-testid="academy-contact-submit">
            {submitting ? copy.saving : copy.save}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4" noValidate>
        {formError && <FormAlert message={formError} />}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input type="tel" name="phone" label={copy.phone} value={phone} onChange={(e) => setPhone(e.target.value)} error={fieldErrors.phone} />
          <Input type="email" name="email" label={copy.email} value={email} onChange={(e) => setEmail(e.target.value)} error={fieldErrors.email} />
        </div>
        <Input name="addressLine1" label={copy.address} placeholder={copy.addressPlaceholder} value={addressLine1}
          onChange={(e) => setAddressLine1(e.target.value)} error={fieldErrors['address.addressLine1']} />
        <div className="grid grid-cols-[1fr_140px] gap-4">
          <Input name="neighborhood" label={copy.neighborhood} value={neighborhood} onChange={(e) => setNeighborhood(e.target.value)} error={fieldErrors['address.neighborhood']} />
          <Input name="postalCode" label={copy.postalCode} inputMode="numeric" value={postalCode} onChange={(e) => setPostalCode(e.target.value)} error={fieldErrors['address.postalCode']} />
        </div>
        <div className="grid grid-cols-[1fr_96px] gap-4">
          <Input name="city" label={copy.city} value={city} onChange={(e) => setCity(e.target.value)} error={fieldErrors['address.city']} />
          <Input name="state" label={copy.state} value={stateCode} maxLength={2} onChange={(e) => setStateCode(e.target.value)} error={fieldErrors['address.state']} />
        </div>
        <Input name="instagram" label={copy.instagram} placeholder="suaacademia" value={instagram}
          onChange={(e) => setInstagram(e.target.value)} error={fieldErrors.instagram} />
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{copy.openingHours}</span>
          <textarea name="openingHours" rows={3} maxLength={300} value={openingHours} placeholder={copy.openingHoursPlaceholder}
            onChange={(e) => setOpeningHours(e.target.value)}
            className="w-full rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-2.5 text-[14px] text-[var(--shapeiro-ink)] placeholder:text-[var(--shapeiro-ink-muted)] focus:border-[var(--shapeiro-ink)] focus:outline-none" />
          {fieldErrors.openingHours && <span className="text-[12px] text-[var(--shapeiro-accent)]">{fieldErrors.openingHours}</span>}
        </label>
        <Select label={copy.timezone} hint={copy.timezoneHint} value={timezone} onChange={(e) => setTimezone(e.target.value)} error={fieldErrors.timezone}>
          {timezoneOptions.map((tz) => <option key={tz.value} value={tz.value}>{tz.label}</option>)}
        </Select>
      </form>
    </Drawer>
  );
}
