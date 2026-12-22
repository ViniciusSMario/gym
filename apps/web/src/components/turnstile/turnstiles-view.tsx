'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ACCESS_DEVICE_KINDS, PERMISSIONS, type AccessDevice, type AccessDeviceKind, type EntrySide } from '@shapeiro/contracts';
import { BandCard, Button, CheckIcon, ConfirmDialog, DoorIcon, Drawer, EmptyState, InnerCard, Input, PlusIcon, Select, StatusPill, Switch } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { turnstileApi } from '../../lib/api-crm';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard } from '../admin-shell';
import { FormAlert } from '../admin/form-alert';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { CheckinTabs } from '../admin/section-tabs';
import { useSession } from '../session-provider';

const copy = ptBR.turnstile;
export function deviceState(d: AccessDevice): { text: string; tone: 'positive' | 'warning' | 'urgent' | 'neutral' } {
  if (!d.enabled) return { text: copy.state.off, tone: 'neutral' };
  if (d.neverConnected) return { text: copy.state.never, tone: 'warning' };
  if (!d.bridgeOnline) return { text: copy.state.bridge, tone: 'urgent' };
  if (d.deviceOnline === false) return { text: copy.state.device, tone: 'urgent' };
  return { text: copy.state.online, tone: 'positive' };
}

type Ask = { kind: 'renew' | 'remove'; device: AccessDevice } | null;

export function TurnstilesView() {
  const { user } = useSession();
  const can = hasPermission(user, PERMISSIONS.ORGANIZATION_UPDATE);
  const loader = useCallback((signal?: AbortSignal) => turnstileApi.list(signal), []);
  const devices = useApiResource(loader, [], can);
  const [form, setForm] = useState<{ device: AccessDevice | null } | null>(null);
  const [pairing, setPairing] = useState<{ id: string; name: string; code: string } | null>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { setData } = devices;

  useEffect(() => {
    if (!can) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') turnstileApi.list().then(setData).catch(() => undefined);
    }, pairing ? 2_000 : 10_000);
    return () => window.clearInterval(timer);
  }, [can, pairing, setData]);

  if (!can) return <AdminAccessDenied permission={PERMISSIONS.ORGANIZATION_UPDATE} />;
  const list = devices.data;

  const confirm = async () => {
    if (!ask) return;
    setPending(true); setError(null);
    try {
      if (ask.kind === 'remove') { await turnstileApi.remove(ask.device.id); setNotice(copy.removed); } else {
        const res = await turnstileApi.pairing(ask.device.id);
        setPairing({ id: res.device.id, name: res.device.name, code: res.pairingCode });
      }
      setAsk(null); await devices.reload();
    } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };
  const linked = pairing ? list?.find((d) => d.id === pairing.id)?.bridgeOnline ?? false : false;

  return (
    <>
      <AdminPageHeader title={copy.title} actions={<Button variant="accent" leftIcon={<PlusIcon size={15} />} onClick={() => setForm({ device: null })} data-testid="turnstile-add">{copy.add}</Button>} />
      <CheckinTabs />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      {!list && devices.loading && <AdminLoadingState />}
      {!list && devices.error && <AdminErrorState error={devices.error} onRetry={() => void devices.reload()} />}
      {list && (
        <BandCard>
          {list.length === 0 ? <EmptyState icon={<DoorIcon size={20} />} title={copy.emptyTitle} description={copy.emptyDescription} /> : (
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {list.map((d) => {
                const state = deviceState(d);
                return (
                  <li key={d.id}>
                    <InnerCard className="flex h-full flex-col gap-4" data-testid="turnstile-card">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className="font-display text-[20px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{d.name}</h2>
                          <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{d.deviceInfo ?? copy.kind[d.kind]}</p>
                        </div>
                        <StatusPill tone={state.tone} data-testid="turnstile-state">{state.text}</StatusPill>
                      </div>
                      <p className="text-[13px] text-[var(--shapeiro-ink-soft)]">
                        {d.kind !== 'RELAY' && fillTemplate(copy.people, { count: d.peopleCount })}
                        {!d.bridgeOnline && d.lastSeenAt && `${d.kind !== 'RELAY' ? ' · ' : ''}${fillTemplate(copy.lastSeen, { when: new Date(d.lastSeenAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) })}`}
                      </p>
                      <div className="mt-auto flex flex-wrap gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setForm({ device: d })}>{copy.actions.edit}</Button>
                        <Button size="sm" variant="secondary" onClick={() => { setError(null); setAsk({ kind: 'renew', device: d }); }}>{copy.actions.pairing}</Button>
                        <Button size="sm" variant="ghost" onClick={() => { setError(null); setAsk({ kind: 'remove', device: d }); }}>{copy.actions.remove}</Button>
                      </div>
                    </InnerCard>
                  </li>
                );
              })}
            </ul>
          )}
        </BandCard>
      )}
      {form && (
        <DeviceForm device={form.device} onClose={() => setForm(null)}
          onCreated={(p) => { setForm(null); setPairing(p); void devices.reload(); }}
          onSaved={() => { setForm(null); setNotice(copy.saved); void devices.reload(); }} />
      )}
      {pairing && <PairingDrawer pairing={pairing} linked={linked} onClose={() => setPairing(null)} />}
      <ConfirmDialog open={ask !== null} tone="danger" loading={pending} error={error}
        title={ask?.kind === 'remove' ? fillTemplate(copy.removeTitle, { name: ask.device.name }) : copy.renewTitle}
        description={ask?.kind === 'remove' ? copy.removeText : copy.renewText} confirmLabel={ask?.kind === 'remove' ? copy.removeConfirm : copy.renewConfirm}
        onConfirm={() => void confirm()} onCancel={() => setAsk(null)} />
    </>
  );
}

function DeviceForm({ device, onClose, onCreated, onSaved }: {
  device: AccessDevice | null; onClose: () => void; onCreated: (p: { id: string; name: string; code: string }) => void; onSaved: () => void;
}) {
  const f = copy.form;
  const [name, setName] = useState(device?.name ?? f.namePlaceholder);
  const [kind, setKind] = useState<AccessDeviceKind>(device?.kind ?? 'CONTROL_ID');
  const [side, setSide] = useState<EntrySide>(device?.entrySide ?? 'clockwise');
  const [enabled, setEnabled] = useState(device?.enabled ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setPending(true); setError(null);
    try {
      if (device) { await turnstileApi.update(device.id, { name, entrySide: side, enabled }); onSaved(); } else {
        const res = await turnstileApi.create({ name, kind, entrySide: side });
        onCreated({ id: res.device.id, name: res.device.name, code: res.pairingCode });
      }
    } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };
  return (
    <Drawer open title={device ? f.editTitle : f.createTitle} closeLabel={ptBR.common.close} onClose={onClose} footer={
      <>
        <Button variant="secondary" onClick={onClose}>{ptBR.common.cancel}</Button>
        <Button variant="primary" type="submit" form="turnstile-form" loading={pending} data-testid="turnstile-save">{device ? f.save : f.create}</Button>
      </>
    }>
      <form id="turnstile-form" className="flex flex-col gap-5" onSubmit={(e) => void submit(e)}>
        {error && <FormAlert message={error} />}
        <Input label={f.name} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} data-testid="turnstile-name" />
        {!device && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{f.kind}</legend>
            {ACCESS_DEVICE_KINDS.map((k) => (
              <label key={k} className={`flex cursor-pointer gap-3 rounded-[16px] border p-3.5 ${kind === k ? 'border-[var(--shapeiro-ink)]' : 'border-[var(--shapeiro-border)] hover:border-[var(--shapeiro-border-strong)]'}`}>
                <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} className="mt-1 accent-[var(--shapeiro-accent)]" data-testid={`turnstile-kind-${k}`} />
                <span>
                  <span className="block text-[14.5px] font-semibold text-[var(--shapeiro-ink)]">{copy.kind[k]}</span>
                  <span className="block text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.kindHint[k]}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {kind === 'CONTROL_ID' && (
          <Select label={f.side} value={side} onChange={(e) => setSide(e.target.value as EntrySide)}>
            <option value="clockwise">{f.clockwise}</option><option value="anticlockwise">{f.anticlockwise}</option>
          </Select>
        )}
        {device && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-[14px] font-medium text-[var(--shapeiro-ink)]">{f.enabled}</span>
            <Switch checked={enabled} onCheckedChange={setEnabled} label={f.enabled} />
          </div>
        )}
      </form>
    </Drawer>
  );
}

function PairingDrawer({ pairing, linked, onClose }: { pairing: { name: string; code: string }; linked: boolean; onClose: () => void }) {
  const p = copy.pairing;
  const [copied, setCopied] = useState(false);
  return (
    <Drawer open title={fillTemplate(p.title, { name: pairing.name })} closeLabel={ptBR.common.close} onClose={onClose}
      footer={<Button onClick={onClose} variant={linked ? 'primary' : 'secondary'}>{p.done}</Button>}>
      <div className="flex flex-col gap-6">
        <ol className="flex flex-col gap-3">
          {p.steps.map((s, i) => (
            <li key={s} className="flex gap-3 text-[14.5px] text-[var(--shapeiro-ink)]">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[12.5px] font-semibold">{i + 1}</span>{s}
            </li>
          ))}
        </ol>
        <a href="/catraca/supineiro-catraca.zip" download data-testid="turnstile-download"
          className="inline-flex h-11 w-fit items-center rounded-full bg-[var(--shapeiro-brand-primary)] px-5 text-[14px] font-medium text-[var(--shapeiro-on-brand)] hover:opacity-90">{p.download}</a>
        <div className="flex flex-col gap-2">
          <label className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]" htmlFor="pairing-code">{p.code}</label>
          <textarea id="pairing-code" readOnly rows={5} value={pairing.code} data-testid="turnstile-code" onFocus={(e) => e.currentTarget.select()}
            className="w-full resize-none break-all rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] p-3 text-[13px] text-[var(--shapeiro-ink)]" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12.5px] text-[var(--shapeiro-ink-muted)]">{p.codeHint}</p>
            <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(pairing.code).then(() => setCopied(true)).catch(() => undefined)}>{copied ? p.copied : p.copy}</Button>
          </div>
        </div>
        <p role="status" data-testid="turnstile-linked" data-linked={linked}
          className={`flex items-center gap-2 rounded-[16px] p-4 text-[14px] font-medium ${linked ? 'bg-[var(--shapeiro-positive-bg)] text-[var(--shapeiro-positive)]' : 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]'}`}>
          {linked && <CheckIcon size={16} />}{linked ? p.connected : p.waiting}
        </p>
      </div>
    </Drawer>
  );
}
