'use client';

import { useCallback, useState } from 'react';
import { CERTIFICATE_VALID_MONTHS, PERMISSIONS, type CertificateSituation, type MemberCertificates } from '@shapeiro/contracts';
import { Button, ConfirmDialog, Drawer, Input, PlusIcon, StatusPill, type StatusTone } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { certificatesApi, documentUrl } from '../../lib/api-documents';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { addMonthsTo, brDate, todayIn } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { Panel, PanelHead } from '../home/home-parts';
import { useSession } from '../session-provider';
import { DocumentFilePicker } from './file-picker';
import { ReviewButtons } from './certificate-review';

const c = ptBR.documents.certificate;
const copy = c.card;
export const CERTIFICATE_TONE: Record<CertificateSituation, StatusTone> = {
  MISSING: 'neutral', PENDING: 'warning', REJECTED: 'urgent', VALID: 'positive', EXPIRING: 'warning', EXPIRED: 'urgent',
};

/** Atestado na ficha do aluno: situação, arquivos guardados e o que foi entregue no balcão. */
export function MemberCertificateCard({ memberId, memberName, timeZone, onNotice }: { memberId: string; memberName: string; timeZone?: string; onNotice: (message: string) => void }) {
  const { user } = useSession();
  const canApprove = hasPermission(user, PERMISSIONS.DOCUMENTS_APPROVE);
  const loader = useCallback((signal?: AbortSignal) => certificatesApi.member(memberId, signal), [memberId]);
  const resource = useApiResource(loader, [memberId], true);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = resource.data;
  if (!data) return null;

  const remove = async () => {
    if (!removing) return;
    setPending(true); setError(null);
    try { resource.setData(await certificatesApi.remove(removing)); setRemoving(null); onNotice(copy.removed); } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };
  return (
    <Panel testId="member-certificate-card">
      <PanelHead title={copy.title} action={<StatusPill tone={CERTIFICATE_TONE[data.situation]} data-testid="member-certificate-status">{c.situation[data.situation]}</StatusPill>} />
      {data.required && data.situation !== 'VALID' && <p className="text-[13px] text-[var(--shapeiro-ink-soft)]">{copy.required}</p>}
      {data.items.length === 0 ? <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.missing}</p> : (
        <ul className="flex flex-col gap-2">
          {data.items.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 rounded-[16px] bg-[var(--shapeiro-field)] px-4 py-3" data-testid="member-certificate-item">
              <div>
                <p className="text-[14px] font-medium text-[var(--shapeiro-ink)]">{c.status[item.status]}
                  <span className="font-normal text-[var(--shapeiro-ink-muted)]"> · {item.sentByMember ? copy.byMember : copy.byTeam}</span></p>
                <p className="mt-0.5 text-[13px] text-[var(--shapeiro-ink-soft)]">
                  {[item.issuedOn && fillTemplate(c.issued, { date: brDate(item.issuedOn) }), item.status === 'APPROVED' && item.expiresOn && fillTemplate(c.validUntil, { date: brDate(item.expiresOn) })].filter(Boolean).join(', ')}
                </p>
                {item.rejectionReason && <p className="mt-0.5 text-[13px] text-[var(--shapeiro-ink-soft)]">{item.rejectionReason}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[13px] font-medium">
                <a href={documentUrl(item.fileUrl)} target="_blank" rel="noreferrer" className="text-[var(--shapeiro-ink)] underline underline-offset-2">{item.isPdf ? c.download : c.open}</a>
                {canApprove && <button type="button" className="text-[var(--shapeiro-ink-muted)] underline underline-offset-2" onClick={() => { setError(null); setRemoving(item.id); }}>{copy.remove}</button>}
              </div>
              {item.status === 'PENDING_REVIEW' && canApprove && (
                <ReviewButtons item={item} memberName={memberName} timeZone={timeZone} onDone={(next, message) => { resource.setData(next); onNotice(message); }} />
              )}
            </li>
          ))}
        </ul>
      )}
      {hasPermission(user, PERMISSIONS.DOCUMENTS_WRITE) && <div><Button size="sm" leftIcon={<PlusIcon size={14} />} onClick={() => setAdding(true)} data-testid="certificate-add">{copy.add}</Button></div>}
      {adding && <AddDrawer memberId={memberId} today={todayIn(timeZone)} onClose={() => setAdding(false)}
        onSaved={(next) => { resource.setData(next); setAdding(false); onNotice(canApprove ? copy.saved : copy.savedPending); }} />}
      <ConfirmDialog open={removing !== null} title={copy.removeTitle} description={copy.removeText} confirmLabel={copy.remove} tone="danger" loading={pending} error={removing ? error : null}
        onConfirm={() => void remove()} onCancel={() => setRemoving(null)} />
    </Panel>
  );
}

function AddDrawer({ memberId, today, onClose, onSaved }: { memberId: string; today: string; onClose: () => void; onSaved: (next: MemberCertificates) => void }) {
  const [file, setFile] = useState<Blob | null>(null);
  const [issuedOn, setIssuedOn] = useState(today);
  const [expiresOn, setExpiresOn] = useState(addMonthsTo(today, CERTIFICATE_VALID_MONTHS));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const save = async () => {
    const found: FieldErrors = {};
    if (!file) found.file = c.needFile;
    if (!issuedOn) found.issuedOn = c.needDate;
    if (!expiresOn) found.expiresOn = c.needDate;
    setErrors(found); setFailure(null);
    if (!file || Object.keys(found).length) return;
    setPending(true);
    try { onSaved(await certificatesApi.send(memberId, file, { issuedOn, expiresOn })); } catch (err) {
      const feedback = apiErrorFeedback(err); setErrors(feedback.fieldErrors); setFailure(feedback.message);
    } finally { setPending(false); }
  };
  return (
    <Drawer open title={copy.addTitle} closeLabel={ptBR.common.close} onClose={onClose} footer={
      <>
        <Button onClick={onClose} disabled={pending}>{ptBR.common.cancel}</Button>
        <Button variant="primary" loading={pending} onClick={() => void save()} data-testid="certificate-save">{copy.save}</Button>
      </>
    }>
      <div className="flex flex-col gap-4">
        {failure && <FormAlert message={failure} />}
        <DocumentFilePicker file={file} error={errors.file} onFile={(f) => { setFile(f); setErrors((e) => ({ ...e, file: '' })); }} onError={(message) => setErrors((e) => ({ ...e, file: message }))} />
        <Input label={c.issuedOn} type="date" max={today} value={issuedOn} error={errors.issuedOn} data-testid="certificate-issued"
          onChange={(e) => { setIssuedOn(e.target.value); if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setExpiresOn(addMonthsTo(e.target.value, CERTIFICATE_VALID_MONTHS)); }} />
        <Input label={c.expiresOn} type="date" min={today} value={expiresOn} error={errors.expiresOn} onChange={(e) => setExpiresOn(e.target.value)} data-testid="certificate-expires" />
      </div>
    </Drawer>
  );
}
