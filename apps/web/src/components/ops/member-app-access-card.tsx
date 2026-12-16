'use client';

import { useCallback, useState } from 'react';
import { PERMISSIONS, type MemberAppInviteResponse } from '@shapeiro/contracts';
import { Button, ConfirmDialog, StatusPill } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { memberAppAccessApi } from '../../lib/api-ops';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { isoToBrDate } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { Panel, PanelHead } from '../home/home-parts';
import { QrCode } from '../qr-code';
import { useSession } from '../session-provider';

const copy = ptBR.ops.memberApp;

/** Cartão "App do aluno" na ficha: libera (link de uso único + QR), mostra o status e tira o acesso. */
export function MemberAppAccessCard({ memberId, onNotice }: { memberId: string; onNotice: (message: string) => void }) {
  const { user } = useSession();
  const canWrite = hasPermission(user, PERMISSIONS.MEMBERS_WRITE);
  const loader = useCallback((signal?: AbortSignal) => memberAppAccessApi.get(memberId, signal), [memberId]);
  const access = useApiResource(loader, [memberId], true);
  const [invite, setInvite] = useState<MemberAppInviteResponse | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);

  const data = invite?.access ?? access.data;
  if (!data) return null;
  const link = invite && typeof window !== 'undefined' ? `${window.location.origin}/app/ativar?token=${invite.token}` : null;

  const generate = async () => {
    setPending(true); setError(null); setCopied(false);
    try {
      setInvite(await memberAppAccessApi.invite(memberId));
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };

  const revoke = async () => {
    setPending(true); setError(null);
    try {
      await memberAppAccessApi.revoke(memberId);
      setInvite(null); setConfirming(false);
      access.reload();
      onNotice(copy.revoked);
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };

  const copyLink = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const tone = data.status === 'ACTIVE' ? 'positive' : data.status === 'INVITED' ? 'warning' : 'neutral';
  return (
    <Panel testId="member-app-card">
      <PanelHead title={copy.cardTitle} action={<StatusPill tone={tone} data-testid="member-app-status">{copy.status[data.status]}</StatusPill>} />
      <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">
        {data.status === 'ACTIVE' && data.email && (
          <>
            {fillTemplate(copy.email, { email: data.email })}
            {' · '}
            {data.lastLoginAt ? fillTemplate(copy.lastLogin, { date: isoToBrDate(data.lastLoginAt) }) : copy.neverLogged}
          </>
        )}
        {data.status === 'INVITED' && data.inviteExpiresAt && fillTemplate(copy.inviteUntil, { date: isoToBrDate(data.inviteExpiresAt) })}
      </p>
      {error && <FormAlert message={error} />}
      {invite && link && (
        <div className="flex flex-col gap-3 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] p-3 sm:flex-row sm:items-start" data-testid="member-app-invite">
          <QrCode value={link} label={copy.qrAlt} size={148} />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <p className="text-[13px] font-medium text-[var(--shapeiro-ink)]">{copy.linkTitle}</p>
            <p className="text-[12px] leading-relaxed text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.linkHint, { date: isoToBrDate(invite.expiresAt) })}</p>
            <input readOnly value={link} aria-label={copy.linkTitle} data-testid="member-app-link" onFocus={(e) => e.currentTarget.select()}
              className="h-9 w-full rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-2.5 font-mono text-[12px] text-[var(--shapeiro-ink)]" />
            <div><Button variant="secondary" size="sm" onClick={() => void copyLink()}>{copied ? copy.copied : copy.copy}</Button></div>
          </div>
        </div>
      )}
      {canWrite && (
        <div className="flex flex-wrap gap-2">
          <Button variant={data.status === 'NONE' ? 'accent' : 'secondary'} size="sm" loading={pending && !confirming} onClick={() => void generate()} data-testid="member-app-invite-button">
            {data.status === 'NONE' ? copy.invite : copy.reinvite}
          </Button>
          {data.status !== 'NONE' && (
            <Button variant="ghost" size="sm" onClick={() => { setError(null); setConfirming(true); }} data-testid="member-app-revoke">{copy.revoke}</Button>
          )}
        </div>
      )}
      <ConfirmDialog open={confirming} title={copy.revokeTitle} description={copy.revokeText} confirmLabel={copy.revoke} tone="danger"
        loading={pending} error={confirming ? error : null} onConfirm={() => void revoke()} onCancel={() => setConfirming(false)} />
    </Panel>
  );
}
