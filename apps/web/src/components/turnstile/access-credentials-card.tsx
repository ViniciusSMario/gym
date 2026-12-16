'use client';

import { useCallback, useState, type FormEvent } from 'react';
import type { AccessDevice, AccessPersonKind } from '@shapeiro/contracts';
import { Button, DoorIcon, Input, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { turnstileApi } from '../../lib/api-crm';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { isoToBrDate } from '../../lib/ops-format';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { Panel, PanelHead } from '../home/home-parts';
import { useTurnstileCommand } from './use-command';

const copy = ptBR.turnstile.credentials;

/** Rosto e cartão da pessoa na catraca. Some quando a academia não tem catraca.
 *  Tudo acontece dentro do próprio cartão: ele também vive dentro da gaveta da equipe. */
export function AccessCredentialsCard({ kind, personId, canEdit, onNotice }: { kind: AccessPersonKind; personId: string; canEdit: boolean; onNotice: (message: string) => void }) {
  const devicesLoader = useCallback((signal?: AbortSignal) => turnstileApi.list(signal), []);
  const devices = useApiResource(devicesLoader, []);
  const loader = useCallback((signal?: AbortSignal) => turnstileApi.credentials(kind, personId, signal), [kind, personId]);
  const credentials = useApiResource(loader, [kind, personId], (devices.data?.length ?? 0) > 0);
  const [enrolling, setEnrolling] = useState<'face' | 'card' | null>(null);
  const [removing, setRemoving] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = credentials.data;
  if (!devices.data?.length || !c) return null;
  const ready = devices.data.filter((d) => d.enabled && d.kind !== 'RELAY' && d.bridgeOnline);

  const remove = async () => {
    setPending(true); setError(null);
    try { credentials.setData(await turnstileApi.forget(kind, personId)); setRemoving(false); onNotice(copy.removed); } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };
  const row = (label: string, value: string, action: React.ReactNode) => (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[var(--shapeiro-field)] px-4 py-3">
      <div><p className="text-[12.5px] text-[var(--shapeiro-ink-muted)]">{label}</p><p className="text-[14px] font-medium text-[var(--shapeiro-ink)]">{value}</p></div>{action}
    </div>
  );
  return (
    <Panel testId="access-credentials">
      <PanelHead icon={<DoorIcon size={16} />} title={copy.title} />
      <div className="flex flex-col gap-2">
        {row(copy.face, c.faceAt ? fillTemplate(copy.since, { date: isoToBrDate(c.faceAt) }) : copy.none, canEdit && (
          <Button size="sm" variant="secondary" disabled={ready.length === 0} onClick={() => setEnrolling('face')} data-testid="enroll-face">{c.faceAt ? copy.redoFace : copy.enrollFace}</Button>
        ))}
        {row(copy.card, c.cardNumber ?? copy.none, canEdit && <Button size="sm" variant="secondary" onClick={() => setEnrolling('card')} data-testid="enroll-card">{c.cardNumber ? copy.redoCard : copy.enrollCard}</Button>)}
      </div>
      {canEdit && ready.length === 0 && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noDevice}</p>}
      {enrolling ? (
        <Enroll key={enrolling} type={enrolling} kind={kind} personId={personId} devices={ready} onClose={() => setEnrolling(null)} onChanged={() => void credentials.reload()}
          onCardSaved={() => { setEnrolling(null); void credentials.reload(); onNotice(copy.cardSaved); }} />
      ) : removing ? (
        <div role="alertdialog" aria-label={copy.removeTitle} className="flex flex-col gap-3 rounded-[16px] bg-[var(--shapeiro-tint-rose)] p-4">
          <p className="text-[14px] text-[var(--shapeiro-ink)]">{copy.removeText}</p>
          {error && <FormAlert message={error} />}
          <div className="flex gap-2">
            <Button variant="primary" size="sm" loading={pending} onClick={() => void remove()} data-testid="credentials-remove-confirm">{copy.remove}</Button>
            <Button size="sm" variant="secondary" onClick={() => setRemoving(false)}>{ptBR.common.cancel}</Button>
          </div>
        </div>
      ) : canEdit && (c.faceAt || c.cardNumber) && <div><Button size="sm" variant="ghost" onClick={() => { setError(null); setRemoving(true); }} data-testid="credentials-remove">{copy.remove}</Button></div>}
    </Panel>
  );
}

function Enroll({ type, kind, personId, devices, onClose, onChanged, onCardSaved }: {
  type: 'face' | 'card'; kind: AccessPersonKind; personId: string; devices: AccessDevice[]; onClose: () => void; onChanged: () => void; onCardSaved: () => void;
}) {
  const [deviceId, setDeviceId] = useState(devices[0]?.id ?? '');
  const [consent, setConsent] = useState(false);
  const [number, setNumber] = useState('');
  const [saving, setSaving] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const { command, waiting, error, run, reset } = useTurnstileCommand(onChanged);
  const problem = error ?? (command?.status === 'FAILED' ? command.error : command?.status === 'EXPIRED' ? copy.expired : null);
  const done = command?.status === 'DONE';
  const saveCard = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true); setCardError(null);
    try { await turnstileApi.setCard(kind, personId, number.trim()); onCardSaved(); } catch (err) { setCardError(apiErrorFeedback(err).message); } finally { setSaving(false); }
  };
  return (
    <section aria-label={type === 'face' ? copy.faceTitle : copy.cardTitle} className="flex flex-col gap-4 border-t border-[var(--shapeiro-border)] pt-4">
        {problem && <FormAlert message={problem} />}
        {done ? <p role="status" data-testid="enroll-done" className="shapeiro-anim-pop rounded-[16px] bg-[var(--shapeiro-positive-bg)] p-4 text-[16px] font-semibold text-[var(--shapeiro-positive)]">{copy.done}</p>
          : waiting ? <p role="status" data-testid="enroll-waiting" className="rounded-[16px] bg-[var(--shapeiro-tint-brand)] p-5 text-[17px] font-semibold text-[var(--shapeiro-tint-brand-ink)]">{type === 'face' ? copy.waitingFace : copy.waitingCard}</p>
            : devices.length > 0 && (
              <>
                {devices.length > 1 && (
                  <Select label={copy.device} value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>{devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
                )}
                {type === 'face' && (
                  <label className="flex items-start gap-3 rounded-[16px] bg-[var(--shapeiro-field)] p-4 text-[14px] text-[var(--shapeiro-ink)]">
                    <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--shapeiro-accent)]" data-testid="enroll-consent" />{copy.consent}
                  </label>
                )}
                <div><Button variant="accent" disabled={type === 'face' && !consent} data-testid="enroll-start"
                  onClick={() => { reset(); void run(() => turnstileApi.enroll(kind, personId, { deviceId, type, consent: type === 'face' && consent })); }}>{problem ? copy.again : copy.start}</Button></div>
              </>
            )}
        {type === 'card' && !done && !waiting && (
          <form className="flex flex-col gap-3" onSubmit={(e) => void saveCard(e)}>
            <Input label={copy.typed} inputMode="numeric" autoFocus value={number} maxLength={20} error={cardError ?? undefined} onChange={(e) => setNumber(e.target.value)} data-testid="card-number" />
            <div><Button type="submit" variant="secondary" loading={saving} disabled={number.trim().length < 4} data-testid="card-save">{copy.saveCard}</Button></div>
          </form>
        )}
        <div><Button size="sm" variant="ghost" onClick={onClose}>{done ? ptBR.common.close : ptBR.common.cancel}</Button></div>
    </section>
  );
}
