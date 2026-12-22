'use client';

import { useCallback, useState, type FormEvent, type ReactNode } from 'react';
import { isValidCpf, type MemberCertificates, type MemberContract, type SignedContract } from '@shapeiro/contracts';
import { Button, InnerCard, Input, StatusPill } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { memberApi } from '../../lib/member-api';
import { brDate, formatCpf, isoToBrDate, todayIn } from '../../lib/ops-format';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { ContractProof } from '../documents/contract-proof';
import { ContractText } from '../documents/contract-text';
import { DocumentFilePicker } from '../documents/file-picker';
import { CERTIFICATE_TONE } from '../documents/member-certificate-card';
import { useMemberSession } from './member-session';
import { MemberHeading } from './member-shell';
import { MemberError, MemberLoading } from './member-today-view';

const copy = ptBR.memberApp.documents;
const digits = (value: string) => value.replace(/\D/g, '');

function Check({ checked, onChange, children, testId, error }: { checked: boolean; onChange: (value: boolean) => void; children: ReactNode; testId: string; error?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5 text-[14.5px] leading-snug text-[var(--shapeiro-ink)]">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--shapeiro-brand-primary)]" />
        <span>{children}</span>
      </label>
      {error && <p role="alert" className="text-[13px] text-[var(--shapeiro-accent)]">{error}</p>}
    </div>
  );
}

function CpfInput({ label, value, error, onChange, testId }: { label: string; value: string; error?: string; onChange: (value: string) => void; testId: string }) {
  return <Input label={label} value={value} inputMode="numeric" autoComplete="off" maxLength={14} error={error} data-testid={testId}
    onChange={(e) => onChange(e.target.value)} onBlur={() => { if (digits(value).length === 11) onChange(formatCpf(digits(value))); }} />;
}

function SignForm({ pending, onSigned, onChanged }: { pending: NonNullable<MemberContract['pending']>; onSigned: (next: MemberContract) => void; onChanged: () => void }) {
  const c = copy.contract;
  const [accepted, setAccepted] = useState(false);
  const [document, setDocument] = useState('');
  const [guardianName, setGuardianName] = useState(pending.guardianName ?? '');
  const [guardianDocument, setGuardianDocument] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const clear = (field: string) => setErrors((x) => (x[field] ? { ...x, [field]: '' } : x));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: FieldErrors = {};
    if (pending.needsDocument && !isValidCpf(digits(document))) found.document = c.needCpf;
    if (pending.needsGuardian && !/\S+\s+\S+/.test(guardianName.trim())) found.guardianName = c.needName;
    if (pending.needsGuardian && !isValidCpf(digits(guardianDocument))) found.guardianDocument = c.needCpf;
    if (!accepted) found.accepted = c.needAccept;
    setErrors(found); setFailure(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      onSigned(await memberApi.signContract({ hash: pending.hash, accepted: true,
        ...(pending.needsDocument ? { document } : {}), ...(pending.needsGuardian ? { guardianName, guardianDocument } : {}) }));
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setErrors(feedback.fieldErrors); setFailure(feedback.message);
      // O texto mudou enquanto o aluno lia: mostra o novo e pede o aceite outra vez
      if (feedback.fieldErrors.contract !== undefined) { setAccepted(false); onChanged(); }
    } finally { setSaving(false); }
  };
  return (
    <form className="flex flex-col gap-4 border-t border-[var(--shapeiro-border)] pt-5" onSubmit={(e) => void submit(e)} noValidate data-testid="contract-sign-form">
      {pending.needsGuardian && (
        <>
          <p className="text-[14px] text-[var(--shapeiro-ink-soft)]">{c.guardianIntro}</p>
          <Input label={c.guardianName} value={guardianName} autoComplete="off" error={errors.guardianName} onChange={(e) => { setGuardianName(e.target.value); clear('guardianName'); }} data-testid="contract-guardian-name" />
          <CpfInput label={c.guardianCpf} value={guardianDocument} error={errors.guardianDocument} onChange={(v) => { setGuardianDocument(v); clear('guardianDocument'); }} testId="contract-guardian-cpf" />
        </>
      )}
      {pending.needsDocument && <CpfInput label={c.cpf} value={document} error={errors.document} onChange={(v) => { setDocument(v); clear('document'); }} testId="contract-cpf" />}
      <Check checked={accepted} onChange={(v) => { setAccepted(v); clear('accepted'); }} error={errors.accepted} testId="contract-accept">
        {pending.needsGuardian ? fillTemplate(c.acceptGuardian, { name: pending.signerName }) : c.accept}
      </Check>
      {failure && <FormAlert message={failure} />}
      <Button variant="accent" type="submit" className="h-12 w-full text-[15px]" loading={saving} data-testid="contract-submit">{c.submit}</Button>
      <p className="text-[12.5px] text-[var(--shapeiro-ink-muted)]">{c.record}</p>
    </form>
  );
}

function Signed({ contract, timeZone, ownName }: { contract: SignedContract; timeZone?: string; ownName: string }) {
  const c = copy.contract;
  const [open, setOpen] = useState(false);
  return (
    <InnerCard className="flex flex-col gap-4 print:border-0 print:p-0 print:shadow-none" data-testid="contract-signed">
      <div>
        <p className="font-display text-[16px] font-semibold text-[var(--shapeiro-ink)]">{contract.title}</p>
        <p className="mt-0.5 text-[13.5px] text-[var(--shapeiro-ink-muted)]">
          {[contract.planName, `${fillTemplate(c.signed, { date: isoToBrDate(contract.signedAt, timeZone) })}${contract.signedByName && contract.signedByName !== ownName ? ` ${fillTemplate(c.signedBy, { name: contract.signedByName })}` : ''}`].filter(Boolean).join(' · ')}
        </p>
      </div>
      {open && <ContractText body={contract.body} className="border-t border-[var(--shapeiro-border)] pt-4 print:text-[12px] print:leading-[1.5]" />}
      {open && contract.method !== 'IN_PERSON_PAPER' && <ContractProof contract={contract} />}
      <div className="flex gap-2 print:hidden">
        <Button className="h-11 flex-1" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="contract-toggle">{open ? c.hide : c.see}</Button>
        {open && <Button className="h-11 flex-1" onClick={() => window.print()}>{c.print}</Button>}
      </div>
    </InnerCard>
  );
}

function ContractSection({ timeZone, ownName }: { timeZone?: string; ownName: string }) {
  const c = copy.contract;
  const loader = useCallback((signal?: AbortSignal) => memberApi.contract(signal), []);
  const resource = useApiResource(loader, [], true);
  const [done, setDone] = useState(false);
  const data = resource.data;
  if (resource.error && !data) return <MemberError message={resource.error.message} onRetry={() => void resource.reload()} />;
  if (!data) return <MemberLoading />;
  return (
    <section className="flex flex-col gap-2">
      <MemberHeading>{c.title}</MemberHeading>
      {done && <p role="status" className="px-1 text-[14px] font-medium text-[var(--shapeiro-positive)]" data-testid="contract-done">{c.done}</p>}
      {data.pending && (
        <InnerCard className="flex flex-col gap-5" data-testid="contract-pending">
          <p className="font-display text-[18px] font-semibold text-[var(--shapeiro-ink)]">{data.pending.title}</p>
          <ContractText body={data.pending.body} />
          <SignForm key={data.pending.hash} pending={data.pending} onSigned={(next) => { resource.setData(next); setDone(true); window.scrollTo({ top: 0 }); }} onChanged={() => void resource.reload()} />
        </InnerCard>
      )}
      {data.signed.map((contract) => <Signed key={contract.id} contract={contract} timeZone={timeZone} ownName={ownName} />)}
      {!data.pending && data.signed.length === 0 && <InnerCard className="text-[14px] text-[var(--shapeiro-ink-muted)]">{data.status === 'HOLDER' ? c.holder : c.nothing}</InnerCard>}
    </section>
  );
}

function CertificateForm({ today, onSent }: { today: string; onSent: (next: MemberCertificates) => void }) {
  const c = copy.certificate; const shared = ptBR.documents.certificate;
  const [file, setFile] = useState<Blob | null>(null);
  const [issuedOn, setIssuedOn] = useState('');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const clear = (field: string) => setErrors((x) => (x[field] ? { ...x, [field]: '' } : x));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: FieldErrors = {};
    if (!file) found.file = shared.needFile;
    if (!issuedOn) found.issuedOn = shared.needDate;
    if (!consent) found.consent = c.needConsent;
    setErrors(found); setFailure(null);
    if (!file || Object.keys(found).length) return;
    setSaving(true);
    try { onSent(await memberApi.sendCertificate(file, issuedOn)); } catch (err) {
      const feedback = apiErrorFeedback(err); setErrors(feedback.fieldErrors); setFailure(feedback.message);
    } finally { setSaving(false); }
  };
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate data-testid="certificate-form">
      <DocumentFilePicker file={file} error={errors.file} onFile={(f) => { setFile(f); clear('file'); }} onError={(message) => setErrors((x) => ({ ...x, file: message }))} />
      <Input label={shared.issuedOn} type="date" max={today} value={issuedOn} error={errors.issuedOn} onChange={(e) => { setIssuedOn(e.target.value); clear('issuedOn'); }} data-testid="certificate-issued" />
      <Check checked={consent} onChange={(v) => { setConsent(v); clear('consent'); }} error={errors.consent} testId="certificate-consent">{c.consent}</Check>
      {failure && <FormAlert message={failure} />}
      <Button variant="accent" type="submit" className="h-12 w-full text-[15px]" loading={saving} data-testid="certificate-submit">{c.send}</Button>
      <p className="text-[12.5px] text-[var(--shapeiro-ink-muted)]">{c.privacy}</p>
    </form>
  );
}

function CertificateSection({ timeZone }: { timeZone?: string }) {
  const c = copy.certificate;
  const loader = useCallback((signal?: AbortSignal) => memberApi.certificate(signal), []);
  const resource = useApiResource(loader, [], true);
  const [sending, setSending] = useState(false);
  const data = resource.data;
  if (resource.error && !data) return <MemberError message={resource.error.message} onRetry={() => void resource.reload()} />;
  if (!data) return null;
  const date = data.validUntil ? brDate(data.validUntil) : null;
  const text = {
    MISSING: data.required ? c.required : c.optional, PENDING: c.waiting,
    REJECTED: fillTemplate(c.rejected, { reason: data.items.find((i) => i.status === 'REJECTED')?.rejectionReason ?? '' }),
    VALID: date ? fillTemplate(c.valid, { date }) : c.validForever, EXPIRING: fillTemplate(c.valid, { date: date ?? '' }), EXPIRED: fillTemplate(c.expired, { date: date ?? '' }),
  }[data.situation];
  // Faltando, recusado ou vencido e exigido: o formulário já vem aberto
  const urgent = data.required && ['MISSING', 'REJECTED', 'EXPIRED'].includes(data.situation);
  return (
    <section className="flex flex-col gap-2 print:hidden">
      <MemberHeading action={data.situation !== 'MISSING' ? <StatusPill tone={CERTIFICATE_TONE[data.situation]} data-testid="certificate-situation">{ptBR.documents.certificate.situation[data.situation]}</StatusPill> : undefined}>{c.title}</MemberHeading>
      <InnerCard className="flex flex-col gap-4" data-testid="certificate-card">
        <p className="text-[14.5px] text-[var(--shapeiro-ink-soft)]" role="status">{text}</p>
        {sending || urgent || data.situation === 'REJECTED'
          ? <CertificateForm today={todayIn(timeZone)} onSent={(next) => { resource.setData(next); setSending(false); }} />
          : <Button className="h-11 w-full" onClick={() => setSending(true)} data-testid="certificate-open">{data.situation === 'MISSING' ? c.send : c.sendNew}</Button>}
      </InnerCard>
    </section>
  );
}

/** Minha conta → Documentos: ler e aceitar o contrato, mandar o atestado. */
export function MemberDocumentsView() {
  const { profile } = useMemberSession();
  const timeZone = profile?.academy.timezone;
  return (
    <>
      <h1 className="px-1 font-display text-[24px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)] print:hidden">{copy.title}</h1>
      <ContractSection timeZone={timeZone} ownName={profile?.fullName ?? ''} />
      <CertificateSection timeZone={timeZone} />
    </>
  );
}
