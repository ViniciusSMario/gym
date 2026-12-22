'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { CERTIFICATE_VALID_MONTHS, PERMISSIONS, type MedicalCertificate, type MemberCertificates } from '@shapeiro/contracts';
import { BadgeCheckIcon, BandCard, Button, ChevronLeftIcon, ClipboardIcon, ConfirmDialog, EmptyState, InnerCard, Input } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { certificatesApi, documentUrl } from '../../lib/api-documents';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { addMonthsTo, brDate, isoToBrDate, todayIn } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard, useAdminShell } from '../admin-shell';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { useSession } from '../session-provider';

const c = ptBR.documents.certificate;
const copy = c.review;

/** Validade e os botões Aprovar / Recusar de um atestado em conferência. */
export function ReviewButtons({ item, memberName, timeZone, onDone }: { item: MedicalCertificate; memberName: string; timeZone?: string; onDone: (next: MemberCertificates, message: string) => void }) {
  const today = todayIn(timeZone);
  const [expiresOn, setExpiresOn] = useState(item.expiresOn ?? addMonthsTo(item.issuedOn ?? today, CERTIFICATE_VALID_MONTHS));
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decide = async (input: Parameters<typeof certificatesApi.review>[1], message: string) => {
    setPending(true); setError(null);
    try { onDone(await certificatesApi.review(item.id, input), fillTemplate(message, { name: memberName })); } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-[170px]"><Input label={c.expiresOn} type="date" min={today} value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} data-testid="review-expires" /></div>
        <Button variant="primary" loading={pending && !rejecting} disabled={!expiresOn} onClick={() => void decide({ decision: 'APPROVE', expiresOn }, copy.approved)} data-testid="review-approve">{copy.approve}</Button>
        <Button disabled={pending} onClick={() => { setError(null); setRejecting(true); }} data-testid="review-reject">{copy.reject}</Button>
      </div>
      {error && !rejecting && <p role="alert" className="text-[13px] text-[var(--shapeiro-accent)]">{error}</p>}
      <ConfirmDialog open={rejecting} title={copy.rejectTitle} confirmLabel={copy.reject} cancelLabel={ptBR.common.cancel} tone="danger" loading={pending} error={rejecting ? error : null}
        description={
          <div className="flex flex-col gap-3">
            <p>{copy.rejectText}</p>
            <Input label={copy.rejectReason} value={reason} maxLength={300} placeholder={copy.rejectPlaceholder} onChange={(e) => setReason(e.target.value)} data-testid="review-reason" />
          </div>
        }
        onCancel={() => setRejecting(false)}
        onConfirm={() => { if (reason.trim().length < 3) { setError(copy.needReason); return; } void decide({ decision: 'REJECT', reason: reason.trim() }, copy.rejected); }} />
    </div>
  );
}

/** Aviso no início e em Alunos: só aparece quando há atestado esperando. */
export function PendingCertificatesBanner() {
  const { user } = useSession();
  const { refreshTick } = useAdminShell();
  const allowed = hasPermission(user, PERMISSIONS.DOCUMENTS_APPROVE);
  const loader = useCallback((signal?: AbortSignal) => certificatesApi.pending(signal), []);
  const pending = useApiResource(loader, [refreshTick], allowed);
  const total = pending.data?.total ?? 0;
  if (!allowed || total === 0) return null;
  return (
    <Link href="/admin/alunos/atestados" data-testid="certificates-banner"
      className="flex items-center gap-3 rounded-[22px] bg-[var(--shapeiro-warning-bg)] px-5 py-3.5 text-[var(--shapeiro-warning)] transition-opacity hover:opacity-90">
      <ClipboardIcon size={18} className="shrink-0" />
      <span className="flex-1 text-[14px] font-semibold">{fillTemplate(copy.banner, { count: total })}</span>
      <span className="text-[13px] font-medium underline underline-offset-4">{copy.bannerAction}</span>
    </Link>
  );
}

/** Alunos → Atestados para conferir. */
export function CertificatesView() {
  const { user } = useSession();
  const { refreshTick } = useAdminShell();
  const allowed = hasPermission(user, PERMISSIONS.DOCUMENTS_APPROVE);
  const loader = useCallback((signal?: AbortSignal) => certificatesApi.pending(signal), []);
  const pending = useApiResource(loader, [refreshTick], allowed);
  const [notice, setNotice] = useState<string | null>(null);
  if (!allowed) return <AdminAccessDenied permission={PERMISSIONS.DOCUMENTS_APPROVE} />;
  const timeZone = user?.organization.timezone;
  return (
    <>
      <Link href="/admin/alunos" className="inline-flex w-fit items-center gap-1.5 text-[13px] text-[var(--shapeiro-ink-muted)] hover:text-[var(--shapeiro-ink)]"><ChevronLeftIcon size={14} /> {copy.back}</Link>
      <AdminPageHeader title={copy.title} />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      {pending.error && !pending.data ? <AdminErrorState error={pending.error} onRetry={() => void pending.reload()} /> : !pending.data ? <AdminLoadingState /> : (
        <BandCard>
          {pending.data.items.length === 0 ? <EmptyState title={copy.empty} description={copy.emptyText} icon={<BadgeCheckIcon size={20} />} /> : pending.data.items.map((item) => (
            <InnerCard key={item.id} className="flex flex-col gap-5 sm:flex-row" data-testid="certificate-pending">
              <a href={documentUrl(item.fileUrl)} target="_blank" rel="noreferrer"
                className="flex h-44 w-full shrink-0 items-center justify-center overflow-hidden rounded-[16px] bg-[var(--shapeiro-field)] sm:w-52">
                {item.isPdf ? <span className="flex flex-col items-center gap-2 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]"><ClipboardIcon size={26} />{c.download}</span>
                  // eslint-disable-next-line @next/next/no-img-element -- arquivo por link assinado da API
                  : <img src={documentUrl(item.fileUrl)} alt={fillTemplate(copy.imageAlt, { name: item.member.name })} className="h-full w-full object-cover object-top" />}
              </a>
              <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
                <div>
                  <Link href={`/admin/alunos/${item.member.id}?aba=cadastro`} className="font-display text-[18px] font-semibold text-[var(--shapeiro-ink)] hover:underline">{item.member.name}</Link>
                  <p className="mt-1 text-[13.5px] text-[var(--shapeiro-ink-soft)]">{item.issuedOn && fillTemplate(c.issued, { date: brDate(item.issuedOn) })}</p>
                  <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.sent, { date: isoToBrDate(item.sentAt, timeZone) })}</p>
                </div>
                <ReviewButtons item={item} memberName={item.member.name} timeZone={timeZone} onDone={(_, message) => { setNotice(message); void pending.reload(); }} />
              </div>
            </InnerCard>
          ))}
        </BandCard>
      )}
    </>
  );
}
