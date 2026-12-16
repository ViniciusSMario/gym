'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { CheckAccessResponse, CheckInResponse, MemberListItem } from '@shapeiro/contracts';
import { BandCard, Button, EmptyState, FocusCard, GymArt, InnerCard, Input, SearchIcon, StatusPill } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { turnstileApi } from '../../lib/api-crm';
import { accessApi, memberAppAccessApi, membersApi } from '../../lib/api-ops';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { accessTone } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied } from '../admin/page-states';
import { FormAlert } from '../admin/form-alert';
import { CheckinTabs } from '../admin/section-tabs';
import { useSession } from '../session-provider';
import { CheckInHero, RecentEntries } from '../home/desk-home';
import { homeApi } from '../../lib/api-home';
import { Avatar } from '../member/parts';
import { DeskTurnstileNote, TurnstileFeed } from '../turnstile/turnstile-feed';
import { useDebounced } from './members-view';
import { CheckinQr } from './checkin-qr';

const copy = ptBR.ops.checkin;

export function CheckinView() {
  const { user, activeUnitId } = useSession();
  const canCheckin = hasPermission(user, PERMISSIONS.ACCESS_CHECKIN);
  const canSearch = hasPermission(user, PERMISSIONS.MEMBERS_READ);
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [selected, setSelected] = useState<Pick<MemberListItem, 'id' | 'fullName' | 'socialName'> | null>(null);
  const [resolving, setResolving] = useState(false);
  const [decision, setDecision] = useState<CheckAccessResponse | null>(null);
  const [result, setResult] = useState<CheckInResponse | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const loader = useCallback((signal?: AbortSignal) => membersApi.list({ q, pageSize: 8 }, signal), [q]);
  const found = useApiResource(loader, [q], canCheckin && canSearch && q.trim().length >= 2);
  const homeLoader = useCallback((signal?: AbortSignal) => homeApi.get(signal), []);
  const home = useApiResource(homeLoader, [], canCheckin && hasPermission(user, PERMISSIONS.ACCESS_READ));
  const tz = user?.organization.timezone ?? 'America/Sao_Paulo';
  const devicesLoader = useCallback((signal?: AbortSignal) => turnstileApi.list(signal), []);
  const devices = useApiResource(devicesLoader, [], canCheckin);
  const { setData: setDevices } = devices;
  const { reload: reloadHome } = home;
  // Alguém passou na catraca: o total do dia e a situação dela mudam junto
  const onTurnstile = useCallback(() => { void reloadHome(); turnstileApi.list().then(setDevices).catch(() => undefined); }, [reloadHome, setDevices]);
  const hasTurnstile = (devices.data?.length ?? 0) > 0 && hasPermission(user, PERMISSIONS.ACCESS_READ);

  if (!canCheckin) return <AdminAccessDenied permission={PERMISSIONS.ACCESS_CHECKIN} />;

  const select = async (member: Pick<MemberListItem, 'id' | 'fullName' | 'socialName'>) => {
    setSelected(member); setDecision(null); setResult(null); setError(null); setOverrideReason('');
    try {
      setDecision(await accessApi.check(member.id));
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    }
  };

  const fromQr = async (code: string) => {
    setResolving(true); setError(null);
    try {
      const member = await memberAppAccessApi.resolveCheckinCode(code);
      await select({ id: member.memberId, fullName: member.fullName, socialName: member.socialName });
    } catch (err) {
      setSelected(null); setDecision(null); setResult(null);
      setError(apiErrorFeedback(err).message);
    } finally {
      setResolving(false);
    }
  };

  const register = async (withOverride: boolean) => {
    if (!selected) return;
    setPending(true); setError(null);
    try {
      const res = await accessApi.checkIn({
        memberId: selected.id,
        ...(withOverride ? { manualOverrideReason: overrideReason.trim() } : {}),
      });
      setResult(res);
      setDecision(res);
      void home.reload();
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };

  const time = result ? new Date(result.evaluatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <>
      <AdminPageHeader title={copy.title} />
      <CheckinTabs />
      {!activeUnitId ? (
        <BandCard><EmptyState title={copy.selectUnit} description={copy.subtitle} /></BandCard>
      ) : (
        <BandCard>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.2fr]">
            <InnerCard className="flex flex-col gap-3">
              <CheckinQr onCode={(code) => void fromQr(code)} pending={resolving} />
              <label className="flex h-12 items-center gap-2.5 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5">
                <SearchIcon size={17} className="shrink-0 text-[var(--shapeiro-ink-muted)]" />
                <input autoFocus type="search" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder={copy.search} aria-label={copy.search} data-testid="checkin-search"
                  className="h-full w-full bg-transparent text-[15px] text-[var(--shapeiro-ink)] outline-none placeholder:text-[var(--shapeiro-ink-muted)]" />
              </label>
              {q.trim().length < 2 ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center">
                  <GymArt name="kettlebell" size={110} strokeWidth={1.5} className="text-[var(--shapeiro-ink-muted)] opacity-60" />
                  <p className="max-w-xs text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.empty}</p>
                </div>
              ) : (
                <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]">
                  {(found.data?.items ?? []).map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => void select(m)} data-testid="checkin-result"
                        className="flex w-full items-center justify-between gap-3 px-1 py-3 text-left hover:bg-[var(--shapeiro-hover)]"
                        style={selected?.id === m.id ? { backgroundColor: 'var(--shapeiro-hover)' } : undefined}>
                        <span className="flex min-w-0 items-center gap-3">
                          <Avatar name={m.socialName || m.fullName} size={32} />
                          <span className="truncate font-medium text-[var(--shapeiro-ink)]">{m.socialName || m.fullName}</span>
                        </span>
                        <StatusPill tone={accessTone(m.access.status)} showDot={false}>{ptBR.ops.status[m.access.status]}</StatusPill>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </InnerCard>

            <div className="flex flex-col gap-3">
              {error && <FormAlert message={error} />}
              {selected && decision && (
                <FocusCard
                  eyebrow={selected.fullName}
                  title={decision.allowed ? copy.allowed : copy.denied}
                  subtitle={decision.reason}
                  data-testid="checkin-decision"
                  key={`${selected.id}-${decision.allowed}`}
                  className="shapeiro-anim-rise"
                >
                  <div className="flex flex-col gap-3 border-t border-[var(--shapeiro-focus-border)] pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill tone={accessTone(decision.status)}>{ptBR.ops.status[decision.status]}</StatusPill>
                      <Link href={`/admin/alunos/${selected.id}`} className="text-[13px] text-[var(--shapeiro-focus-ink)] underline underline-offset-2">
                        {ptBR.ops.members.open}
                      </Link>
                    </div>
                    {result?.checkedIn ? (
                      <p className="shapeiro-anim-pop flex items-center gap-2 text-[14px] font-medium text-[var(--shapeiro-focus-ink)]" data-testid="checkin-registered">{fillTemplate(copy.registered, { time })}</p>
                    ) : result && !result.checkedIn ? (
                      <p className="text-[14px] text-[var(--shapeiro-focus-ink)]">{fillTemplate(copy.deniedRegistered, { reason: result.reason })}</p>
                    ) : null}
                    {result?.turnstile && <DeskTurnstileNote turnstile={result.turnstile} />}
                    {!result?.checkedIn && decision.allowed && (
                      <div><Button variant="accent" loading={pending} onClick={() => void register(false)} data-testid="checkin-register">{copy.register}</Button></div>
                    )}
                    {!result?.checkedIn && !decision.allowed && (decision.manualOverrideAvailable ? (
                      <div className="flex flex-col gap-2">
                        <p className="text-[13px] font-medium text-[var(--shapeiro-focus-ink)]">{copy.overrideTitle}</p>
                        <Input label={copy.overrideReason} hint={copy.overrideHint} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} data-testid="checkin-override-reason" />
                        <div>
                          <Button variant="secondary" loading={pending} disabled={overrideReason.trim().length < 3} onClick={() => void register(true)} data-testid="checkin-override">
                            {copy.overrideAction}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[13px] text-[var(--shapeiro-focus-muted)]">{copy.overrideUnavailable}</p>
                    ))}
                  </div>
                </FocusCard>
              )}
              {hasTurnstile && <TurnstileFeed devices={devices.data!} tz={tz} onSelect={(m) => void select(m)} onNew={onTurnstile} />}
              {home.data?.checkIns && (
                <>
                  <CheckInHero checkIns={home.data.checkIns} tz={tz} compact hideAction />
                  {!hasTurnstile && <RecentEntries checkIns={home.data.checkIns} tz={tz} limit={selected ? 4 : 8} />}
                </>
              )}
            </div>
          </div>
        </BandCard>
      )}
    </>
  );
}
