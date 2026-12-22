'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CONTRACT_BODY_MIN, CONTRACT_VARIABLES, contractGaps, DEFAULT_CONTRACT_BODY, DEFAULT_CONTRACT_TITLE, PERMISSIONS, renderTemplate, unknownVariables, type ContractModelResponse,
} from '@shapeiro/contracts';
import { BandCard, Button, ConfirmDialog, InnerCard, Input, PencilIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { contractsApi } from '../../lib/api-documents';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { isoToBrDate } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard } from '../admin-shell';
import { FormAlert } from '../admin/form-alert';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { AcademyTabs } from '../admin/section-tabs';
import { useSession } from '../session-provider';
import { textareaClass } from '../whatsapp/parts';
import { ContractText } from './contract-text';

const copy = ptBR.documents.contract;
const heading = 'font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]';

/** Configurações → Academia → Contrato: o texto, quem já assinou e quem falta. */
export function ContractModelView() {
  const { user } = useSession();
  const canRead = hasPermission(user, PERMISSIONS.CONTRACTS_READ);
  const canEdit = hasPermission(user, PERMISSIONS.ORGANIZATION_UPDATE);
  const loader = useCallback((signal?: AbortSignal) => contractsApi.model(signal), []);
  const resource = useApiResource(loader, [], canRead);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.CONTRACTS_READ} />;
  const data = resource.data;
  const model = data?.model ?? null;

  const remove = async () => {
    setPending(true); setError(null);
    try { resource.setData(await contractsApi.removeModel()); setRemoving(false); setNotice(copy.removed); } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };

  return (
    <>
      <AdminPageHeader title={ptBR.admin.nav.organization} />
      <AcademyTabs />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      {resource.error && !data ? <AdminErrorState error={resource.error} onRetry={() => void resource.reload()} /> : !data ? <AdminLoadingState /> : editing ? (
        <ContractEditor model={model} academy={user?.organization.name ?? ''} onCancel={() => setEditing(false)}
          onSaved={(next, gaps) => { resource.setData(next); setEditing(false); setNotice(gaps ? copy.savedGaps : copy.saved); }} />
      ) : !model ? (
        <BandCard>
          <InnerCard className="flex flex-col items-start gap-4 p-7" data-testid="contract-empty">
            <h2 className="max-w-[520px] font-display text-[24px] font-semibold leading-tight tracking-[-0.015em] text-[var(--shapeiro-ink)]">{copy.empty.title}</h2>
            <p className="max-w-[620px] text-[14.5px] leading-relaxed text-[var(--shapeiro-ink-soft)]">{copy.empty.text}</p>
            {canEdit && <Button variant="primary" onClick={() => { setNotice(null); setEditing(true); }} data-testid="contract-start">{copy.empty.start}</Button>}
            <p className="max-w-[620px] text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.lawyer}</p>
          </InnerCard>
        </BandCard>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <InnerCard className="flex flex-col gap-5" data-testid="contract-model">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className={heading}>{model.title}</h2>
                <p className="mt-0.5 text-[13px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.version, { version: model.version, date: isoToBrDate(model.updatedAt, user?.organization.timezone) })}</p>
              </div>
              {canEdit && (
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => { setError(null); setRemoving(true); }}>{copy.remove}</Button>
                  <Button size="sm" leftIcon={<PencilIcon size={14} />} onClick={() => { setNotice(null); setEditing(true); }} data-testid="contract-edit">{copy.edit}</Button>
                </div>
              )}
            </div>
            <Gaps body={model.body} />
            <ContractText body={model.body} className="border-t border-[var(--shapeiro-border)] pt-5" />
          </InnerCard>
          <Signatures data={data} />
        </div>
      )}
      <ConfirmDialog open={removing} title={copy.removeTitle} description={copy.removeText} confirmLabel={copy.remove} tone="danger" loading={pending}
        error={removing ? error : null} onConfirm={() => void remove()} onCancel={() => setRemoving(false)} />
    </>
  );
}

function Gaps({ body }: { body: string }) {
  const gaps = contractGaps(body);
  if (!gaps.length) return null;
  return (
    <div className="rounded-[16px] bg-[var(--shapeiro-warning-bg)] px-4 py-3 text-[13.5px] text-[var(--shapeiro-warning)]" data-testid="contract-gaps">
      <p className="font-semibold">{fillTemplate(copy.gaps, { count: gaps.length })}</p>
      <ul className="mt-1 list-disc pl-5">{gaps.map((g) => <li key={g}>{g}</li>)}</ul>
    </div>
  );
}

function Signatures({ data }: { data: ContractModelResponse }) {
  const missing = data.total - data.signed;
  return (
    <InnerCard className="flex flex-col gap-4" data-testid="contract-signatures">
      <h2 className={heading}>{copy.signedTitle}</h2>
      {data.total === 0 ? <p className="text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.noMembers}</p> : (
        <div>
          <p className="font-display text-[34px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[var(--shapeiro-ink)]">{fillTemplate(copy.signedCount, { signed: data.signed, total: data.total })}</p>
          <p className="mt-2 text-[13px] text-[var(--shapeiro-ink-muted)]">{missing === 0 ? copy.allSigned : copy.signedHint}</p>
        </div>
      )}
      <p className="text-[13px] text-[var(--shapeiro-ink-soft)]">{data.required ? copy.ruleOn : copy.ruleOff}{' '}
        <Link href="/admin/regras" className="font-medium text-[var(--shapeiro-ink)] underline underline-offset-2">{copy.seeRules}</Link></p>
      {data.pending.length > 0 && (
        <div className="border-t border-[var(--shapeiro-border)] pt-4">
          <h3 className="text-[13px] font-semibold text-[var(--shapeiro-ink)]">{copy.missing}</h3>
          <ul className="mt-2 flex max-h-[420px] flex-col overflow-y-auto">
            {data.pending.map((p) => (
              <li key={p.memberId} className="border-b border-[var(--shapeiro-border)] py-2 last:border-0">
                <Link href={`/admin/alunos/${p.memberId}?aba=cadastro`} className="text-[14px] font-medium text-[var(--shapeiro-ink)] hover:underline">{p.name}</Link>
                <p className="text-[12.5px] text-[var(--shapeiro-ink-muted)]">{p.planName}{!p.hasApp && ` · ${copy.noApp}`}</p>
              </li>
            ))}
          </ul>
          {missing > data.pending.length && <p className="pt-2 text-[12.5px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.more, { count: missing - data.pending.length })}</p>}
        </div>
      )}
    </InnerCard>
  );
}

function ContractEditor({ model, academy, onCancel, onSaved }: {
  model: ContractModelResponse['model']; academy: string; onCancel: () => void; onSaved: (next: ContractModelResponse, gaps: boolean) => void;
}) {
  const [title, setTitle] = useState(model?.title ?? DEFAULT_CONTRACT_TITLE);
  const [body, setBody] = useState(model?.body ?? DEFAULT_CONTRACT_BODY);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const wrong = useMemo(() => unknownVariables(body, CONTRACT_VARIABLES), [body]);
  const valid = title.trim().length >= 3 && body.trim().length >= CONTRACT_BODY_MIN && wrong.length === 0;

  const insert = (name: string) => {
    const el = areaRef.current; const at = el?.selectionStart ?? body.length; const end = el?.selectionEnd ?? at;
    setBody(`${body.slice(0, at)}{${name}}${body.slice(end)}`);
    window.requestAnimationFrame(() => { el?.focus({ preventScroll: true }); const pos = at + name.length + 2; el?.setSelectionRange(pos, pos); });
  };
  const save = async () => {
    setPending(true); setError(null);
    try { onSaved(await contractsApi.saveModel({ title, body }), contractGaps(body).length > 0); } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2" data-testid="contract-editor">
      <InnerCard className="flex flex-col gap-4">
        <Input label={copy.name} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} data-testid="contract-title" />
        <div className="flex flex-col gap-2">
          <label htmlFor="contract-body" className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{copy.body}</label>
          <textarea id="contract-body" ref={areaRef} rows={24} value={body} onChange={(e) => setBody(e.target.value)} className={textareaClass} data-testid="contract-body" />
          <p className="text-[12.5px] text-[var(--shapeiro-ink-muted)]">{copy.formatHint}</p>
          {wrong.length > 0 && <p role="alert" className="text-[13px] text-[var(--shapeiro-accent)]">{fillTemplate(copy.wrongFields, { fields: wrong.map((w) => `{${w}}`).join(', ') })}</p>}
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{copy.fields}</p>
          <div className="flex flex-wrap gap-1.5">
            {CONTRACT_VARIABLES.map((v) => <button key={v} type="button" onClick={() => insert(v)} className="rounded-full bg-[var(--shapeiro-field)] px-2.5 py-1 text-[12.5px] font-medium text-[var(--shapeiro-ink)] hover:bg-[var(--shapeiro-hover)]">{v}</button>)}
          </div>
        </div>
        <Gaps body={body} />
        <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.lawyer}</p>
        {error && <FormAlert message={error} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button disabled={pending} onClick={onCancel}>{ptBR.common.cancel}</Button>
          <Button variant="primary" loading={pending} disabled={!valid} onClick={() => void save()} data-testid="contract-save">{copy.save}</Button>
        </div>
      </InnerCard>
      <InnerCard className="flex flex-col gap-4">
        <div><h2 className={heading}>{copy.preview}</h2><p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.previewHint}</p></div>
        <ContractText body={renderTemplate(body, { ...copy.example, academia: academy, cnpj: '00.000.000/0001-00' })} />
      </InnerCard>
    </div>
  );
}
