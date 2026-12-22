'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { PaperContractSchema, PERMISSIONS, type MemberContract } from '@shapeiro/contracts';
import { Button, ConfirmDialog, Drawer, Input, StatusPill, type StatusTone } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { contractsApi } from '../../lib/api-documents';
import { apiErrorFeedback, zodFieldErrors, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { formatCpf, isoToBrDate } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { Panel, PanelHead } from '../home/home-parts';
import { useSession } from '../session-provider';

const copy = ptBR.documents.contract.card;
const TONE: Record<MemberContract['status'], StatusTone> = { NONE: 'neutral', DAILY: 'neutral', HOLDER: 'neutral', PENDING: 'warning', SIGNED: 'positive' };
const TEXT = { NONE: copy.none, DAILY: copy.daily, HOLDER: copy.holder, PENDING: copy.pending, SIGNED: null } as const;

/** Contrato na ficha do aluno: situação, ver e imprimir, e registrar a via assinada no papel. */
export function MemberContractCard({ memberId, timeZone, onNotice }: { memberId: string; timeZone?: string; onNotice: (message: string) => void }) {
  const { user } = useSession();
  const loader = useCallback((signal?: AbortSignal) => contractsApi.member(memberId, signal), [memberId]);
  const resource = useApiResource(loader, [memberId], true);
  const [paper, setPaper] = useState(false);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = resource.data;
  if (!data) return null;
  const sheet = `/admin/alunos/${memberId}/contrato`;

  const undo = async () => {
    if (!undoing) return;
    setPending(true); setError(null);
    try { resource.setData(await contractsApi.undoPaper(undoing)); setUndoing(null); onNotice(copy.undone); } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };
  return (
    <Panel testId="member-contract-card">
      <PanelHead title={copy.title} action={<StatusPill tone={TONE[data.status]} data-testid="member-contract-status">{copy.status[data.status]}</StatusPill>} />
      {TEXT[data.status] && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{TEXT[data.status]}</p>}
      {data.signed.length > 0 && (
        <ul className="flex flex-col gap-2">
          {data.signed.map((c) => (
            <li key={c.id} className="rounded-[16px] bg-[var(--shapeiro-field)] px-4 py-3" data-testid="member-contract-signed">
              <p className="text-[14px] font-medium text-[var(--shapeiro-ink)]">{c.title}{c.planName && <span className="font-normal text-[var(--shapeiro-ink-muted)]"> · {c.planName}</span>}</p>
              <p className="mt-0.5 text-[13px] text-[var(--shapeiro-ink-soft)]">{fillTemplate(copy.signedLine, { name: c.signedByName ?? '', date: isoToBrDate(c.signedAt, timeZone), method: copy.method[c.method] })}</p>
              <div className="mt-2 flex flex-wrap items-center gap-4 text-[13px] font-medium">
                <Link href={`${sheet}?contrato=${c.id}`} className="text-[var(--shapeiro-ink)] underline underline-offset-2">{copy.open}</Link>
                {c.method === 'IN_PERSON_PAPER' && hasPermission(user, PERMISSIONS.CONTRACTS_TERMINATE) && (
                  <button type="button" className="text-[var(--shapeiro-ink-muted)] underline underline-offset-2" onClick={() => { setError(null); setUndoing(c.id); }}>{copy.undo}</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {data.status === 'PENDING' && (
        <div className="flex flex-wrap gap-2">
          <Link href={sheet} data-testid="member-contract-open"
            className="inline-flex h-9 items-center rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-4 text-[13px] font-medium text-[var(--shapeiro-ink)] hover:bg-[var(--shapeiro-hover)]">{copy.open}</Link>
          {hasPermission(user, PERMISSIONS.CONTRACTS_SIGN) && <Button size="sm" onClick={() => setPaper(true)} data-testid="member-contract-paper">{copy.paper}</Button>}
        </div>
      )}
      {paper && data.pending && (
        <PaperDrawer memberId={memberId} suggested={data.pending.guardianName ?? data.pending.signerName} onClose={() => setPaper(false)}
          onSaved={(next) => { resource.setData(next); setPaper(false); onNotice(copy.paperSaved); }} />
      )}
      <ConfirmDialog open={undoing !== null} title={copy.undoTitle} description={copy.undoText} confirmLabel={copy.undo} tone="danger" loading={pending} error={undoing ? error : null}
        onConfirm={() => void undo()} onCancel={() => setUndoing(null)} />
    </Panel>
  );
}

function PaperDrawer({ memberId, suggested, onClose, onSaved }: { memberId: string; suggested: string; onClose: () => void; onSaved: (next: MemberContract) => void }) {
  const [name, setName] = useState(suggested);
  const [document, setDocument] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const save = async () => {
    const parsed = PaperContractSchema.safeParse({ signedByName: name, ...(document.trim() ? { signedByDocument: document } : {}) });
    if (!parsed.success) { setErrors(zodFieldErrors(parsed.error)); return; }
    setErrors({}); setFailure(null); setPending(true);
    try { onSaved(await contractsApi.paper(memberId, parsed.data)); } catch (err) {
      const feedback = apiErrorFeedback(err); setErrors(feedback.fieldErrors); setFailure(feedback.message);
    } finally { setPending(false); }
  };
  return (
    <Drawer open title={copy.paperTitle} closeLabel={ptBR.common.close} onClose={onClose} footer={
      <>
        <Button onClick={onClose} disabled={pending}>{ptBR.common.cancel}</Button>
        <Button variant="primary" loading={pending} onClick={() => void save()} data-testid="paper-save">{copy.paperSave}</Button>
      </>
    }>
      <div className="flex flex-col gap-4">
        <p className="text-[14px] text-[var(--shapeiro-ink-soft)]">{copy.paperText}</p>
        {failure && <FormAlert message={failure} />}
        <Input label={copy.paperName} value={name} error={errors.signedByName} onChange={(e) => setName(e.target.value)} data-testid="paper-name" />
        <Input label={copy.paperDocument} value={document} inputMode="numeric" error={errors.signedByDocument} onChange={(e) => setDocument(e.target.value)} onBlur={() => setDocument((v) => (v.replace(/\D/g, '').length === 11 ? formatCpf(v.replace(/\D/g, '')) : v))} data-testid="paper-document" />
      </div>
    </Drawer>
  );
}
