'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import { PERMISSIONS } from '@shapeiro/contracts';
import { AlertCircleIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { whatsappApi } from '../../lib/api-crm';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { useSession } from '../session-provider';

const copy = ptBR.crm;

export function useCrmAccess() {
  const { user } = useSession();
  const on = Boolean(user?.enabledModules.includes('crm'));
  return {
    user, canRead: on && hasPermission(user, PERMISSIONS.CRM_READ), canWrite: on && hasPermission(user, PERMISSIONS.CRM_WRITE),
    isOwner: on && hasPermission(user, PERMISSIONS.ORGANIZATION_UPDATE), tz: user?.organization.timezone ?? 'America/Sao_Paulo',
  };
}

/** Faixa de aviso quando o número está fora do ar ou em modo de teste. */
export function ConnectionNotice() {
  const { canRead, isOwner } = useCrmAccess();
  const loader = useCallback((signal?: AbortSignal) => whatsappApi.status(signal), []);
  const status = useApiResource(loader, [], canRead).data;
  if (!status) return null;
  if (status.state === 'connected') {
    return status.simulated ? <p className="rounded-[16px] bg-[var(--shapeiro-tint-sand)] px-4 py-3 text-[13.5px] font-medium text-[var(--shapeiro-tint-sand-ink)]">{copy.simulated}</p> : null;
  }
  return (
    <div role="status" data-testid="wa-offline" className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[var(--shapeiro-tint-rose)] px-4 py-3 text-[14px] text-[var(--shapeiro-tint-rose-ink)]">
      <span className="flex items-center gap-2.5"><AlertCircleIcon size={16} className="shrink-0" />{copy.offline.text}</span>
      {isOwner ? <Link href="/admin/conversas/conexao" className="font-semibold underline underline-offset-2">{copy.offline.action}</Link> : <span>{copy.offline.ask}</span>}
    </div>
  );
}

export const textareaClass = 'w-full rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-2.5 text-[14.5px] leading-[1.5] text-[var(--shapeiro-ink)] outline-none placeholder:text-[var(--shapeiro-ink-muted)] focus:border-[var(--shapeiro-border-strong)]';

/** "agora", "14:32", "ontem" ou "12/11", como no celular. */
export function shortWhen(iso: string, timeZone: string): string {
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(d);
  const at = new Date(iso); const now = new Date();
  if (day(at) === day(now)) return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone }).format(at);
  if (day(at) === day(new Date(now.getTime() - 86_400_000))) return copy.inbox.yesterday.toLowerCase();
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone }).format(at);
}
