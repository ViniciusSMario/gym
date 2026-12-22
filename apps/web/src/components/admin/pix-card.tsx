'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { buildPixCode, PERMISSIONS, PIX_KEY_TYPES, SavePixSettingsSchema, type PixKeyType, type PixSettings } from '@shapeiro/contracts';
import { Button, Drawer, InnerCard, Input, PencilIcon, PlusIcon, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { organizationApi, unitsApi } from '../../lib/api';
import { apiErrorFeedback, zodFieldErrors, type FieldErrors } from '../../lib/form-errors';
import { formatPixKey } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { QrCode } from '../qr-code';
import { useSession } from '../session-provider';
import { FormAlert } from './form-alert';

const copy = ptBR.ops.academy.pix;
const FORM_ID = 'academy-pix-form';

/** Chave Pix da academia. Só quem administra vê e troca: ela decide para onde vai o dinheiro dos alunos. */
export function PixCard({ academyName }: { academyName: string }) {
  const { user } = useSession();
  const allowed = hasPermission(user, PERMISSIONS.ORGANIZATION_UPDATE);
  const loader = useCallback(async (signal?: AbortSignal) => {
    const [settings, units] = await Promise.all([
      organizationApi.pix(signal), hasPermission(user, PERMISSIONS.UNITS_READ) ? unitsApi.list(signal) : Promise.resolve([]),
    ]);
    return { pix: settings.pix, city: (units.find((u) => u.isDefault) ?? units[0])?.address.city ?? '' };
  }, [user]);
  const resource = useApiResource(loader, [], allowed);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  if (!allowed || !resource.data) return null;
  const { pix, city } = resource.data;

  const done = (next: PixSettings | null, message: string) => { resource.setData({ pix: next, city }); setEditing(false); setNotice(message); };
  return (
    <InnerCard className="flex flex-col gap-4" data-testid="academy-pix-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.title}</h2>
        <Button variant={pix ? 'secondary' : 'primary'} size="sm" leftIcon={pix ? <PencilIcon size={14} /> : <PlusIcon size={14} />}
          onClick={() => { setNotice(null); setEditing(true); }} data-testid="academy-pix-edit">{pix ? copy.edit : copy.add}</Button>
      </div>
      {notice && <p role="status" className="text-[13px] text-[var(--shapeiro-positive)]">{notice}</p>}
      {pix ? (
        <dl className="grid grid-cols-1 gap-x-4 gap-y-3 border-t border-[var(--shapeiro-border)] pt-4 text-[13px] sm:grid-cols-3">
          {[[copy.types[pix.keyType], formatPixKey(pix.keyType, pix.key)], [copy.receiverName, pix.receiverName], [copy.city, pix.city]].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-[12px] text-[var(--shapeiro-ink-muted)]">{label}</dt>
              <dd className="mt-0.5 break-all font-medium tabular-nums text-[var(--shapeiro-ink)]">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{pix ? copy.onHint : copy.offHint}</p>
      {editing && <PixDrawer pix={pix} suggested={{ receiverName: academyName, city }} onClose={() => setEditing(false)} onDone={done} />}
    </InnerCard>
  );
}

function PixDrawer({ pix, suggested, onClose, onDone }: {
  pix: PixSettings | null; suggested: { receiverName: string; city: string };
  onClose: () => void; onDone: (pix: PixSettings | null, message: string) => void;
}) {
  const [keyType, setKeyType] = useState<PixKeyType>(pix?.keyType ?? 'CNPJ');
  const [key, setKey] = useState(pix ? formatPixKey(pix.keyType, pix.key) : '');
  const [receiverName, setReceiverName] = useState(pix?.receiverName ?? suggested.receiverName);
  const [city, setCity] = useState(pix?.city ?? suggested.city);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const parsed = SavePixSettingsSchema.safeParse({ keyType, key, receiverName, city });
  useEffect(() => { setErrors({}); }, [keyType]);

  const run = async (action: () => Promise<{ pix: PixSettings | null }>, message: string) => {
    setPending(true); setFailure(null);
    try {
      onDone((await action()).pix, message);
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setErrors(feedback.fieldErrors); setFailure(feedback.message);
    } finally {
      setPending(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!parsed.success) { setErrors(zodFieldErrors(parsed.error)); return; }
    setErrors({});
    void run(() => organizationApi.savePix(parsed.data), copy.saved);
  };

  return (
    <Drawer open title={copy.drawerTitle} closeLabel={ptBR.common.close} onClose={() => { if (!pending) onClose(); }}
      footer={(
        <>
          {pix && <Button variant="ghost" className="mr-auto" disabled={pending} onClick={() => void run(() => organizationApi.removePix(), copy.removed)} data-testid="academy-pix-remove">{copy.remove}</Button>}
          <Button variant="secondary" onClick={onClose} disabled={pending}>{ptBR.common.cancel}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" loading={pending} data-testid="academy-pix-save">{copy.save}</Button>
        </>
      )}>
      <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure && <FormAlert message={failure} />}
        <Select label={copy.keyType} value={keyType} onChange={(e) => { setKeyType(e.target.value as PixKeyType); setKey(''); }} data-testid="academy-pix-type">
          {PIX_KEY_TYPES.map((type) => <option key={type} value={type}>{copy.types[type]}</option>)}
        </Select>
        <Input label={copy.key} value={key} onChange={(e) => setKey(e.target.value)} error={errors.key} placeholder={copy.placeholders[keyType]}
          inputMode={keyType === 'EMAIL' ? 'email' : keyType === 'CPF' || keyType === 'PHONE' ? 'numeric' : 'text'} autoComplete="off" data-testid="academy-pix-key" />
        <Input label={copy.receiverName} hint={copy.receiverHint} value={receiverName} onChange={(e) => setReceiverName(e.target.value)} error={errors.receiverName} data-testid="academy-pix-name" />
        <Input label={copy.city} value={city} onChange={(e) => setCity(e.target.value)} error={errors.city} data-testid="academy-pix-city" />
        {parsed.success && (
          <div className="flex flex-col items-center gap-3 border-t border-[var(--shapeiro-border)] pt-4 text-center">
            <p className="text-[13px] text-[var(--shapeiro-ink-soft)]">{copy.testHint}</p>
            <QrCode value={buildPixCode(parsed.data)} label={copy.testLabel} size={180} testId="academy-pix-test-qr" />
          </div>
        )}
      </form>
    </Drawer>
  );
}
