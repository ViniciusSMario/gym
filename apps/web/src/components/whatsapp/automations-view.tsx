'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ABSENCE_LIMITS, AUTOMATIONS, AUTOMATION_LIMITS, PERMISSIONS, automationDefinition, isAbsenceKey, renderTemplate, unknownVariables,
  type AutomationKey, type WaAutomation, type WaAutomationPreview,
} from '@shapeiro/contracts';
import { BandCard, Button, Drawer, Input, SkeletonBlock, Switch } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { whatsappApi } from '../../lib/api-crm';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { formatPhone } from '../../lib/ops-format';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard } from '../admin-shell';
import { FormAlert } from '../admin/form-alert';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState } from '../admin/page-states';
import { WhatsappTabs } from '../admin/section-tabs';
import { ConnectionNotice, textareaClass, useCrmAccess } from './parts';

const copy = ptBR.crm.automations;
const EXAMPLE: Record<string, string> = { nome: 'Marina', academia: 'sua academia', plano: 'Mensal', valor: 'R$ 129,90', vencimento: '10/05', dias: '10', dia: 'amanhã', hora: '18:00' };

export function AutomationsView() {
  const { canRead, isOwner, user } = useCrmAccess();
  const loader = useCallback((signal?: AbortSignal) => whatsappApi.automations(signal), []);
  const list = useApiResource(loader, [], canRead);
  const [editing, setEditing] = useState<{ key: AutomationKey; turnOn: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.CRM_READ} />;
  const academy = user?.organization.branding.brandName || user?.organization.name || EXAMPLE.academia!;
  const values = { ...EXAMPLE, academia: academy };

  const toggle = async (a: WaAutomation, on: boolean) => {
    // Ligar passa pela tela que mostra quem vai receber; desligar é na hora
    if (on) { setEditing({ key: a.key, turnOn: true }); return; }
    setError(null);
    try { list.setData(await whatsappApi.saveAutomation(a.key, { enabled: false })); } catch (err) { setError(apiErrorFeedback(err).message); }
  };

  return (
    <>
      <AdminPageHeader title={ptBR.crm.title} />
      <WhatsappTabs />
      <ConnectionNotice />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      {error && <FormAlert message={error} />}
      {list.error && !list.data && <AdminErrorState error={list.error} onRetry={() => void list.reload()} />}
      <BandCard>
        {!list.data ? <SkeletonBlock className="h-80 w-full" rounded="card" /> : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-1 pb-4">
              <p className="text-[14.5px] text-[var(--shapeiro-ink-soft)]">{fillTemplate(copy.hours, { from: AUTOMATION_LIMITS.startHour, to: AUTOMATION_LIMITS.endHour })}{!isOwner && ` ${copy.onlyOwner}`}</p>
              <p className="text-[14.5px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{fillTemplate(copy.today, { count: list.data.sentToday, limit: AUTOMATION_LIMITS.perDay })}</p>
            </div>
            <ul className="flex flex-col gap-2">
              {AUTOMATIONS.map((def) => {
                const a = list.data!.items.find((x) => x.key === def.key);
                if (!a) return null;
                return (
                  <li key={def.key} data-testid={`automation-${def.key}`} className="grid grid-cols-[1fr_auto] items-start gap-x-5 gap-y-3 rounded-[20px] bg-[var(--shapeiro-card)] p-5 md:grid-cols-[230px_1fr_auto]">
                    <div>
                      <h2 className="font-display text-[18px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{def.name}</h2>
                      <p className="mt-0.5 text-[13px] text-[var(--shapeiro-ink-muted)]">{def.days ? `${a.days} ${def.when.charAt(0).toLowerCase()}${def.when.slice(1)}` : def.when}</p>
                      {a.sentLast30Days > 0 && <p className="mt-2 text-[13px] font-medium tabular-nums text-[var(--shapeiro-ink-soft)]">{fillTemplate(copy.sent, { count: a.sentLast30Days })}{a.returnedLast30Days !== null && `, ${fillTemplate(copy.returned, { count: a.returnedLast30Days })}`}</p>}
                      {def.key === 'ABSENT_AGAIN' && a.enabled && !list.data!.items.find((x) => x.key === 'ABSENT')?.enabled && <p className="mt-2 text-[13px] font-medium text-[var(--shapeiro-warning)]">{copy.needsFirst}</p>}
                    </div>
                    <p className={`order-3 col-span-2 w-fit max-w-[620px] whitespace-pre-wrap rounded-[18px] rounded-bl-[6px] px-4 py-3 text-[14.5px] leading-[1.5] md:order-none md:col-span-1 ${a.enabled ? 'bg-[var(--shapeiro-tint-brand)] text-[var(--shapeiro-ink)]' : 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-muted)]'}`}>
                      {renderTemplate(a.template, values)}
                    </p>
                    <div className="flex flex-col items-end gap-3">
                      <Switch checked={a.enabled} disabled={!isOwner} label={def.name} onCheckedChange={(on) => void toggle(a, on)} data-testid={`automation-switch-${def.key}`} />
                      {isOwner && <Button size="sm" variant="ghost" onClick={() => setEditing({ key: a.key, turnOn: false })}>{copy.edit}</Button>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="px-1 pt-4 text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.optOut}</p>
          </>
        )}
      </BandCard>
      {editing && list.data && (
        <EditAutomation automation={list.data.items.find((x) => x.key === editing.key)!} turnOn={editing.turnOn} values={values} onClose={() => setEditing(null)}
          onSaved={(next) => { list.setData(next); setEditing(null); setNotice(copy.saved); }} />
      )}
    </>
  );
}

function EditAutomation({ automation, turnOn, values, onClose, onSaved }: {
  automation: WaAutomation; turnOn: boolean; values: Record<string, string>; onClose: () => void; onSaved: (next: Awaited<ReturnType<typeof whatsappApi.automations>>) => void;
}) {
  const def = automationDefinition(automation.key);
  const [template, setTemplate] = useState(automation.template);
  const [days, setDays] = useState(String(automation.days));
  const [preview, setPreview] = useState<WaAutomationPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const daysNumber = def.days ? Number(days) : undefined;
  const wrong = unknownVariables(template, def.variables);
  const valid = template.trim().length >= 5 && wrong.length === 0 && (!def.days || (days !== '' && Number.isInteger(daysNumber) && daysNumber! >= def.days.min && daysNumber! <= def.days.max));

  useEffect(() => {
    if (!valid) return;
    let stopped = false;
    const timer = window.setTimeout(() => {
      whatsappApi.previewAutomation(def.key, { template, ...(daysNumber !== undefined ? { days: daysNumber } : {}) }).then((p) => { if (!stopped) setPreview(p); }).catch(() => undefined);
    }, 400);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [valid, template, daysNumber, def.key]);

  const insert = (name: string) => {
    const el = areaRef.current; const at = el?.selectionStart ?? template.length; const end = el?.selectionEnd ?? at;
    setTemplate(`${template.slice(0, at)}{${name}}${template.slice(end)}`);
    window.requestAnimationFrame(() => { el?.focus(); const pos = at + name.length + 2; el?.setSelectionRange(pos, pos); });
  };
  const save = async () => {
    setPending(true); setError(null);
    try {
      onSaved(await whatsappApi.saveAutomation(def.key, { template, ...(daysNumber !== undefined ? { days: daysNumber } : {}), ...(turnOn ? { enabled: true } : {}) }));
    } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };
  return (
    <Drawer open title={def.name} closeLabel={ptBR.common.close} onClose={onClose} footer={
      <>
        <Button variant="secondary" onClick={onClose}>{ptBR.common.cancel}</Button>
        <Button variant={turnOn ? 'accent' : 'primary'} loading={pending} disabled={!valid} onClick={() => void save()} data-testid="automation-save">{turnOn ? copy.turnOn : copy.save}</Button>
      </>
    }>
      <div className="flex flex-col gap-5">
        {error && <FormAlert message={error} />}
        {def.days && <Input label={def.when} type="number" min={def.days.min} max={def.days.max} value={days} onChange={(e) => setDays(e.target.value)} className="max-w-[140px]" />}
        {isAbsenceKey(def.key) && <p className="text-[13.5px] text-[var(--shapeiro-ink-soft)]" data-testid="automation-absence-hint">{fillTemplate(def.key === 'ABSENT' ? copy.absentHint : copy.absentAgainHint, { limit: ABSENCE_LIMITS.perDay, max: ABSENCE_LIMITS.maxDays, gap: ABSENCE_LIMITS.gapDays })}</p>}
        <div className="flex flex-col gap-2">
          <label htmlFor="automation-text" className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{copy.message}</label>
          <textarea id="automation-text" ref={areaRef} rows={6} maxLength={1000} value={template} onChange={(e) => setTemplate(e.target.value)} className={textareaClass} data-testid="automation-template" />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[12.5px] text-[var(--shapeiro-ink-muted)]">{copy.variables}</span>
            {def.variables.map((v) => <button key={v} type="button" onClick={() => insert(v)} className="rounded-full bg-[var(--shapeiro-field)] px-2.5 py-1 text-[12.5px] font-medium text-[var(--shapeiro-ink)] hover:bg-[var(--shapeiro-hover)]">{v}</button>)}
          </div>
          {wrong.length > 0 && <p className="text-[13px] text-[var(--shapeiro-accent)]">{`Não existe ${wrong.map((w) => `{${w}}`).join(', ')} neste aviso.`}</p>}
        </div>
        <section className="flex flex-col gap-3" aria-live="polite" data-testid="automation-preview">
          <h3 className="font-display text-[16px] font-semibold text-[var(--shapeiro-ink)]">{copy.previewTitle}</h3>
          {preview && (
            <p className="text-[14px] text-[var(--shapeiro-ink-soft)]">
              {preview.total === 0 ? copy.previewNone : fillTemplate(isAbsenceKey(def.key) && preview.total > ABSENCE_LIMITS.perDay ? copy.previewQueue : copy.previewCount, { count: preview.total, limit: ABSENCE_LIMITS.perDay })}{preview.withoutPhone > 0 && ` · ${fillTemplate(copy.withoutPhone, { count: preview.withoutPhone })}`}
            </p>
          )}
          {(preview?.items ?? []).map((p) => (
            <div key={p.phone} className="rounded-[16px] bg-[var(--shapeiro-field)] p-3.5">
              <p className="text-[13px] font-semibold text-[var(--shapeiro-ink)]">{p.name} <span className="font-normal tabular-nums text-[var(--shapeiro-ink-muted)]">{formatPhone(p.phone)}</span></p>
              <p className="mt-1 whitespace-pre-wrap text-[14px] text-[var(--shapeiro-ink-soft)]">{p.text}</p>
            </div>
          ))}
          {preview?.total === 0 && valid && (
            <div className="rounded-[16px] bg-[var(--shapeiro-field)] p-3.5">
              <p className="text-[13px] font-semibold text-[var(--shapeiro-ink)]">{copy.example}</p>
              <p className="mt-1 whitespace-pre-wrap text-[14px] text-[var(--shapeiro-ink-soft)]">{renderTemplate(template, values)}</p>
            </div>
          )}
        </section>
      </div>
    </Drawer>
  );
}
