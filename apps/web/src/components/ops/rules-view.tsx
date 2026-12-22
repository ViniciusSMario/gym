'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { BusinessRuleKey, BusinessRuleOverrides, BusinessRuleValues } from '@shapeiro/contracts';
import { BandCard, Button, InnerCard, Input, PlusIcon, RefreshIcon, Select, StatusPill, Switch, TrashIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { businessRulesApi } from '../../lib/api-ops';
import { formatDateTime } from '../../lib/format';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { formatCents, parseMoneyToCents } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import {
  describeRuleValue, MEMBER_FIELD_LABELS, RULE_CATALOG, secondsToTime, timeToSeconds, type RuleDefinition, type RuleSection,
} from '../../lib/rule-catalog';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard } from '../admin-shell';
import { AdminPageHeader } from '../admin/page-header';
import { AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { FormAlert } from '../admin/form-alert';
import { ContractRuleWarning } from '../documents/contract-rule-warning';
import { useSession } from '../session-provider';
import { AcademyTabs } from '../admin/section-tabs';

const copy = ptBR.ops.rules;
const SECTIONS: RuleSection[] = ['access', 'dates', 'sale', 'freeze', 'cancel', 'cash', 'members', 'followup', 'agenda'];
type Draft = Partial<Record<BusinessRuleKey, unknown>>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function RulesView() {
  const { user } = useSession();
  const canManage = hasPermission(user, PERMISSIONS.RULES_MANAGE);
  const canHistory = hasPermission(user, PERMISSIONS.AUDIT_READ);
  const viewLoader = useCallback((signal?: AbortSignal) => businessRulesApi.view(signal), []);
  const view = useApiResource(viewLoader, [], true);
  const historyLoader = useCallback((signal?: AbortSignal) => businessRulesApi.history(signal), []);
  const history = useApiResource(historyLoader, [], canHistory);
  const [draft, setDraft] = useState<Draft>({});
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const values = view.data?.values;
  const valueOf = <K extends BusinessRuleKey>(key: K): BusinessRuleValues[K] | undefined =>
    (key in draft ? draft[key] : values?.[key]) as BusinessRuleValues[K] | undefined;
  const changedKeys = useMemo(
    () => (Object.keys(draft) as BusinessRuleKey[]).filter((k) => values && !same(draft[k], values[k])),
    [draft, values],
  );

  const change = (key: BusinessRuleKey, value: unknown, error?: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: error }));
  };

  const after = async (fn: () => Promise<unknown>, success: string) => {
    setPending(true); setMessage(null);
    try {
      await fn();
      setDraft({}); setErrors({});
      setNotice(success);
      await Promise.all([view.reload(), canHistory ? history.reload() : Promise.resolve()]);
    } catch (err) {
      setMessage(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };

  const save = () => {
    const settings = Object.fromEntries(changedKeys.map((k) => [k, draft[k]])) as BusinessRuleOverrides;
    void after(() => businessRulesApi.update(settings), copy.saved);
  };

  const hasErrors = Object.values(errors).some(Boolean);

  return (
    <>
      <AdminPageHeader
        title={ptBR.admin.nav.organization}
      />
      <AcademyTabs />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      {!canManage && <InnerCard padding="sm"><p className="text-[13px] text-[var(--shapeiro-ink-soft)]">{copy.readOnly}</p></InnerCard>}
      {message && <FormAlert message={message} />}

      {view.loading && !view.data ? (
        <AdminLoadingState />
      ) : view.error || !view.data ? (
        view.error ? <AdminErrorState error={view.error} onRetry={() => void view.reload()} /> : null
      ) : (
        <BandCard>
          {SECTIONS.map((section) => (
            <InnerCard key={section} className="flex flex-col gap-1">
              <h2 className="pb-2 font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.sections[section]}</h2>
              {RULE_CATALOG.filter((d) => d.section === section).map((def) => {
                const source = view.data!.sources[def.key] ?? 'DEFAULT';
                const overriddenHere = source === 'ORGANIZATION';
                return (
                  <div key={def.key} className="flex flex-col gap-3 border-t border-[var(--shapeiro-border)] py-4 first:border-t-0 md:flex-row md:items-start md:justify-between" data-testid={`rule-${def.key}`}>
                    <div className="min-w-0 md:max-w-[55%]">
                      <p className="font-medium text-[var(--shapeiro-ink)]">{def.label}</p>
                      <p className="mt-0.5 text-[13px] text-[var(--shapeiro-ink-muted)]">{def.help}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--shapeiro-ink-muted)]">
                        <StatusPill tone={source === 'DEFAULT' ? 'neutral' : 'warning'} showDot={false}>{copy.source[source]}</StatusPill>
                        <span>{fillTemplate(copy.factory, { value: describeRuleValue(def.key, view.data!.defaults[def.key]) })}</span>
                        {canManage && overriddenHere && (
                          <button type="button" className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-[var(--shapeiro-ink)]"
                            disabled={pending} onClick={() => void after(() => businessRulesApi.restore([def.key]), copy.restored)}>
                            <RefreshIcon size={12} /> {copy.restore}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="md:w-[40%]">
                      <RuleControlInput def={def} value={valueOf(def.key)} disabled={!canManage || pending} error={errors[def.key]} onChange={(v, err) => change(def.key, v, err)} />
                      {def.key === 'requireSignedContract' && draft.requireSignedContract === true && !values?.requireSignedContract && hasPermission(user, PERMISSIONS.CONTRACTS_READ) && <ContractRuleWarning />}
                      {def.key === 'requireValidMedicalCertificate' && draft.requireValidMedicalCertificate === true && !values?.requireValidMedicalCertificate && (
                        <p className="mt-2 text-[13px] font-medium text-[var(--shapeiro-warning)]">{ptBR.documents.certificate.turnOnWarning}</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </InnerCard>
          ))}

          {canManage && changedKeys.length > 0 && (
            <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-[var(--shapeiro-radius-card)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-4 shadow-[var(--shapeiro-shadow-menu)]">
              <span className="text-[14px] text-[var(--shapeiro-ink)]">{fillTemplate(copy.changes, { count: changedKeys.length })}</span>
              <div className="flex gap-2">
                <Button variant="secondary" disabled={pending} onClick={() => { setDraft({}); setErrors({}); }}>{copy.discard}</Button>
                <Button variant="primary" loading={pending} disabled={hasErrors} onClick={save} data-testid="rules-save">{pending ? copy.saving : copy.save}</Button>
              </div>
            </div>
          )}

          {canHistory && (
            <InnerCard className="flex flex-col gap-3">
              <h2 className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.historyTitle}</h2>
              {!history.data?.items.length ? (
                <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.historyEmpty}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)] text-[13px]" data-testid="rules-history">
                  {history.data.items.map((h) => (
                    <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5">
                      <span>
                        <span className="font-medium text-[var(--shapeiro-ink)]">{RULE_CATALOG.find((d) => d.key === h.ruleKey)?.label ?? h.ruleKey}</span>
                        <span className="text-[var(--shapeiro-ink-soft)]"> · {fillTemplate(copy.historyLine, {
                          who: h.changedByName ?? '—', old: describeRuleValue(h.ruleKey, h.oldValue), new: describeRuleValue(h.ruleKey, h.newValue),
                        })}</span>
                      </span>
                      <span className="text-[var(--shapeiro-ink-muted)]">{formatDateTime(h.changedAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </InnerCard>
          )}
        </BandCard>
      )}
    </>
  );
}

function RuleControlInput({ def, value, disabled, error, onChange }: {
  def: RuleDefinition; value: unknown; disabled: boolean; error?: string; onChange: (value: unknown, error?: string) => void;
}) {
  const c = def.control;
  const [text, setText] = useState<string>('');
  useEffect(() => {
    if (c.type === 'number' || c.type === 'percent') setText(String(value ?? '').replace('.', ','));
    if (c.type === 'time') setText(secondsToTime(Number(value ?? 0)));
    if (c.type === 'money') setText(formatCents(Number(value ?? 0)).replace(/^R\$\s?/, ''));
  }, [value, c.type]);

  switch (c.type) {
    case 'boolean':
      return (
        <div className="flex items-center justify-end gap-3 text-[14px] text-[var(--shapeiro-ink-soft)]">
          <span>{value ? copy.yes : copy.no}</span>
          <Switch label={def.label} checked={Boolean(value)} disabled={disabled} onCheckedChange={(v) => onChange(v)} />
        </div>
      );
    case 'number':
    case 'percent': {
      const max = c.type === 'percent' ? 100 : c.max;
      const min = c.type === 'percent' ? 0 : c.min;
      return (
        <Input aria-label={def.label} inputMode="decimal" value={text} disabled={disabled} error={error}
          hint={c.type === 'percent' ? '%' : c.suffix}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value.replace(',', '.'));
            const ok = e.target.value.trim() !== '' && Number.isFinite(n) && n >= min && n <= max && (c.type === 'percent' || Number.isInteger(n));
            onChange(ok ? n : value, ok ? undefined : `${min}–${max}`);
          }} />
      );
    }
    case 'money':
      return (
        <Input aria-label={def.label} inputMode="decimal" value={text} disabled={disabled} error={error} hint="R$"
          onChange={(e) => {
            setText(e.target.value);
            const cents = parseMoneyToCents(e.target.value);
            onChange(cents ?? value, cents === null ? ptBR.validation.invalid : undefined);
          }} />
      );
    case 'time':
      return (
        <Input aria-label={def.label} type="time" step={1} value={text} disabled={disabled} error={error}
          onChange={(e) => {
            setText(e.target.value);
            const seconds = timeToSeconds(e.target.value);
            onChange(seconds ?? value, seconds === null ? ptBR.validation.invalid : undefined);
          }} />
      );
    case 'enum':
      return (
        <Select aria-label={def.label} value={String(value ?? '')} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {c.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      );
    case 'fields': {
      const selected = new Set((value as string[] | undefined) ?? []);
      return (
        <div className="flex flex-wrap justify-end gap-x-4 gap-y-2 text-[14px] text-[var(--shapeiro-ink)]">
          {Object.entries(MEMBER_FIELD_LABELS).map(([field, label]) => (
            <label key={field} className="flex items-center gap-2">
              <input type="checkbox" className="h-4 w-4" checked={field === 'fullName' || selected.has(field)}
                disabled={disabled || field === 'fullName'}
                onChange={(e) => {
                  const next = new Set(selected); next.add('fullName');
                  if (e.target.checked) next.add(field); else next.delete(field);
                  onChange(Object.keys(MEMBER_FIELD_LABELS).filter((f) => next.has(f)));
                }} />
              {label}
            </label>
          ))}
        </div>
      );
    }
    case 'reasons': {
      const reasons = (value as Array<{ code: string; label: string; requiresText: boolean }> | undefined) ?? [];
      const update = (next: typeof reasons) => {
        const invalid = next.length === 0 || next.some((r) => !r.label.trim());
        onChange(next, invalid ? ptBR.validation.required : undefined);
      };
      return (
        <div className="flex flex-col gap-2">
          {reasons.map((r, i) => (
            <div key={r.code} className="flex items-center gap-2">
              <input aria-label={copy.reasonLabel} value={r.label} disabled={disabled}
                onChange={(e) => update(reasons.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                className="h-9 min-w-0 flex-1 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3 text-[13px] text-[var(--shapeiro-ink)] outline-none focus:border-[var(--shapeiro-border-strong)]" />
              <label className="flex shrink-0 items-center gap-1.5 text-[12px] text-[var(--shapeiro-ink-muted)]">
                <input type="checkbox" checked={r.requiresText} disabled={disabled}
                  onChange={(e) => update(reasons.map((x, j) => (j === i ? { ...x, requiresText: e.target.checked } : x)))} />
                {copy.reasonRequiresText}
              </label>
              <button type="button" aria-label={copy.removeReason} disabled={disabled || reasons.length <= 1}
                onClick={() => update(reasons.filter((_, j) => j !== i))}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[var(--shapeiro-ink-muted)] hover:bg-[var(--shapeiro-hover)] disabled:opacity-40">
                <TrashIcon size={14} />
              </button>
            </div>
          ))}
          {error && <p className="text-[12px] text-[var(--shapeiro-accent)]">{error}</p>}
          {!disabled && (
            <div>
              <Button variant="ghost" size="sm" leftIcon={<PlusIcon size={14} />}
                onClick={() => update([...reasons, { code: `CUSTOM_${Date.now().toString(36).toUpperCase()}`, label: '', requiresText: false }])}>
                {copy.addReason}
              </Button>
            </div>
          )}
        </div>
      );
    }
    default:
      return null;
  }
}
