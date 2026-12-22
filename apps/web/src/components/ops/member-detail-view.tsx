'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PERMISSIONS, ageOnDate } from '@shapeiro/contracts';
import type { BusinessRuleValues, FollowUpCode, MemberDetail } from '@shapeiro/contracts';
import {
  Button, ChevronLeftIcon, ClipboardIcon, ConfirmDialog, Drawer, FocusCard, Input, LockIcon, PencilIcon, PlusIcon, Select,
  SnowflakeIcon, StatusPill, TicketIcon, UsersIcon, XIcon,
} from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { whatsappApi } from '../../lib/api-crm';
import { businessRulesApi, membersApi, subscriptionsApi } from '../../lib/api-ops';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { accessTone, addDaysTo, brDate, daysBetweenInclusive, formatCents, formatCpf, formatPhone, isoToBrDate, todayIn } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { Avatar } from '../member/parts';
import { BodyTab } from '../member/body-tab';
import { OverviewTab, type AlertAction, type ProfileTab } from '../member/overview-tab';
import { TrainingTab } from '../member/training-tab';
import { useMemberProfile } from '../member/use-member-profile';
import { ObjectiveForm } from '../progress/member-progress-view';
import { Empty, Panel, PanelHead } from '../home/home-parts';
import { AccessCredentialsCard } from '../turnstile/access-credentials-card';
import { MemberCertificateCard } from '../documents/member-certificate-card';
import { MemberContractCard } from '../documents/member-contract-card';
import { MemberAppAccessCard } from './member-app-access-card';
import { MemberChargesCard } from '../finance/member-charges-card';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard } from '../admin-shell';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { useSession } from '../session-provider';
import { MemberFormDrawer } from './member-form-drawer';

const copy = ptBR.ops.memberDetail;
const pc = ptBR.ops.memberProfile;
const TABS: readonly ProfileTab[] = ['resumo', 'corpo', 'treino', 'financeiro', 'cadastro'];
/** Endereços antigos das abas (links salvos, avisos do início) caem na aba nova certa. */
const LEGACY_TAB: Record<string, ProfileTab> = { avaliacao: 'corpo', evolucao: 'corpo' };
const chip = 'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium';
const actionLink = 'inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-medium transition-opacity hover:opacity-90';

type Sub = MemberDetail['subscriptions'][number];
type Dialog =
  | { kind: 'freeze'; sub: Sub }
  | { kind: 'unfreeze'; sub: Sub }
  | { kind: 'cancel'; sub: Sub }
  | { kind: 'block' }
  | null;

/** WhatsApp do aluno (DDI 55 quando o número é brasileiro sem DDI). */
function whatsappHref(phone: string | null): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  return `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}`;
}

export function MemberDetailView({ memberId }: { memberId: string }) {
  const router = useRouter();
  const { user } = useSession();
  const canRead = hasPermission(user, PERMISSIONS.MEMBERS_READ);
  const canWrite = hasPermission(user, PERMISSIONS.MEMBERS_WRITE);
  const canSell = hasPermission(user, PERMISSIONS.SUBSCRIPTIONS_WRITE);
  const canCancel = hasPermission(user, PERMISSIONS.SUBSCRIPTIONS_CANCEL);
  const canAssess = hasPermission(user, PERMISSIONS.ASSESSMENTS_WRITE);
  const canPlanTraining = hasPermission(user, PERMISSIONS.WORKOUTS_WRITE);
  const requested = useSearchParams().get('aba');

  const loader = useCallback((signal?: AbortSignal) => membersApi.detail(memberId, signal), [memberId]);
  const detail = useApiResource(loader, [memberId], canRead);
  const rulesLoader = useCallback((signal?: AbortSignal) => businessRulesApi.view(signal), []);
  const rules = useApiResource(rulesLoader, [], canRead);
  const profile = useMemberProfile(memberId, detail.data ?? null);

  const [editing, setEditing] = useState(false);
  const [addingDependent, setAddingDependent] = useState(false);
  const [objective, setObjective] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.MEMBERS_READ} />;
  if (detail.loading && !detail.data) return <AdminLoadingState />;
  if (detail.error || !detail.data) {
    return detail.error ? <AdminErrorState error={detail.error} onRetry={() => void detail.reload()} /> : null;
  }

  const { member, access, subscriptions, holder, dependents } = detail.data;
  const tz = user?.organization.timezone;
  const tzOf = (unitId: string) => user?.accessibleUnits.find((u) => u.id === unitId)?.timezone ?? tz;
  const current = subscriptions.find((s) => s.id === access.subscriptionId) ?? null;
  const blocked = member.status === 'BLOCKED';
  const hasLiveSub = subscriptions.some((s) => ['PENDING', 'ACTIVE', 'PAST_DUE', 'FROZEN'].includes(s.status)
    && (!s.currentPeriodEnd || new Date(s.currentPeriodEnd).getTime() >= Date.now()));
  const lastClosed = subscriptions.find((s) => s.status === 'CANCELED' || s.status === 'EXPIRED');
  const sellHref = `/admin/alunos/${member.id}/plano${lastClosed && !hasLiveSub ? `?anterior=${lastClosed.id}` : ''}`;
  const showSell = canSell && !hasLiveSub && !blocked;
  const newAssessmentHref = `/admin/avaliacoes/nova?aluno=${member.id}`;

  const done = async (message: string) => {
    setDialog(null);
    setNotice(message);
    profile.reload();
    await detail.reload();
  };

  const name = member.socialName || member.fullName;
  const progressProfile = profile.progress.data?.profile ?? null;
  const goal = progressProfile?.goal ?? null;
  const weeklyTarget = progressProfile?.weeklyTarget ?? null;
  const age = member.birthDate ? ageOnDate(member.birthDate, todayIn(tz)) : null;
  // Com o WhatsApp da academia ligado no sistema, a conversa abre aqui dentro
  const inside = Boolean(user?.enabledModules.includes('crm')) && hasPermission(user, PERMISSIONS.CRM_WRITE);
  const whatsapp = whatsappHref(member.phone);
  const openChat = async () => {
    try { const c = await whatsappApi.start({ memberId: member.id }); router.push(`/admin/conversas?c=${c.id}`); } catch (err) { setNotice(apiErrorFeedback(err).message); }
  };
  const tabs = TABS.filter((t) => (t === 'corpo' ? profile.canBody : t === 'treino' ? profile.canTrain : true));
  const wanted = requested ? LEGACY_TAB[requested] ?? requested : null;
  const tab: ProfileTab = tabs.includes(wanted as ProfileTab) ? (wanted as ProfileTab) : 'resumo';
  const go = (next: ProfileTab) => router.replace(`/admin/alunos/${member.id}${next === 'resumo' ? '' : `?aba=${next}`}`, { scroll: false });

  /** O botão que resolve cada aviso, conforme o que o perfil pode fazer. */
  const actionFor = (code: FollowUpCode): AlertAction | null => {
    const a = pc.overview.actions;
    if (code === 'OVERDUE') return { label: a.OVERDUE, onClick: () => go('financeiro') };
    if (code === 'NO_PLAN') return showSell ? { label: lastClosed ? copy.reactivate : copy.sellPlan, href: sellHref } : null;
    if (code === 'ABSENT' || code === 'NEVER_CAME') return !whatsapp ? null : inside ? { label: a.ABSENT, onClick: () => void openChat() } : { label: a.ABSENT, href: whatsapp, external: true };
    if (code === 'NO_ASSESSMENT' || code === 'REASSESSMENT_DUE') return canAssess ? { label: a.NO_ASSESSMENT, href: newAssessmentHref } : { label: a.seeBody, onClick: () => go('corpo') };
    if (code === 'NO_WORKOUT') return canPlanTraining ? { label: a.NO_WORKOUT, onClick: () => go('treino') } : null;
    if (code === 'WORKOUT_RENEWAL') return canPlanTraining ? { label: a.WORKOUT_RENEWAL, onClick: () => go('treino') } : null;
    if (code === 'GOAL_LATE') return { label: a.GOAL_LATE, onClick: () => go('corpo') };
    return null;
  };

  const goalText = `${goal ? ptBR.ops.workouts.goal[goal] : pc.noGoal}${weeklyTarget ? ` · ${fillTemplate(ptBR.ops.progress.profile.weeklyOption, { count: weeklyTarget })}` : ''}`;
  const contact = [
    member.phone && inside && whatsapp ? (
      <button key="phone" type="button" onClick={() => void openChat()} className="tabular-nums hover:text-[var(--shapeiro-ink)] hover:underline" data-testid="member-phone">{formatPhone(member.phone)}</button>
    ) : member.phone ? (
      <a key="phone" href={whatsapp ?? `tel:${member.phone}`} target={whatsapp ? '_blank' : undefined} rel="noreferrer" className="tabular-nums hover:text-[var(--shapeiro-ink)] hover:underline" data-testid="member-phone">
        {formatPhone(member.phone)}
      </a>
    ) : null,
    member.email ? <a key="email" href={`mailto:${member.email}`} className="hover:text-[var(--shapeiro-ink)] hover:underline">{member.email}</a> : null,
    age !== null ? <span key="age">{fillTemplate(pc.age, { age })}</span> : null,
    <span key="since">{fillTemplate(pc.since, { date: isoToBrDate(member.createdAt, tz) })}</span>,
    member.registrationCode ? <span key="code">{fillTemplate(pc.header.code, { code: member.registrationCode })}</span> : null,
  ].filter(Boolean);

  return (
    <>
      <Link href="/admin/alunos" className="inline-flex w-fit items-center gap-1.5 text-[13px] text-[var(--shapeiro-ink-muted)] hover:text-[var(--shapeiro-ink)]">
        <ChevronLeftIcon size={14} /> {copy.back}
      </Link>

      <header className="relative isolate flex flex-wrap items-start justify-between gap-5 overflow-hidden rounded-[28px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-5 sm:p-6" data-testid="member-header">
        <div className="flex min-w-0 items-start gap-4">
          <Avatar name={name} size={72} />
          <div className="min-w-0">
            <h1 className="font-display text-[30px] font-semibold leading-tight tracking-[-0.01em] text-[var(--shapeiro-ink)]" data-testid="member-name">{name}</h1>
            {member.socialName && <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{member.fullName}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StatusPill tone={accessTone(access.status)} data-testid="member-status">{ptBR.ops.status[access.status]}</StatusPill>
              {access.planName && (
                <span className={`${chip} bg-[var(--shapeiro-field)] tabular-nums text-[var(--shapeiro-ink-soft)]`}>
                  <TicketIcon size={13} /> {access.planName} · {copy.dueLabel.toLowerCase()} {brDate(access.dueDate)}
                </span>
              )}
              {profile.canTrain && (canPlanTraining ? (
                <button type="button" onClick={() => setObjective(true)} data-testid="member-goal"
                  className={`${chip} ${goal ? 'bg-[var(--shapeiro-tint-brand)] text-[var(--shapeiro-tint-brand-ink)]' : 'border border-dashed border-[var(--shapeiro-border-strong)] text-[var(--shapeiro-ink-soft)]'} hover:brightness-[0.97]`}
                  aria-label={`${pc.header.editGoal}: ${goalText}`}>
                  {goalText} <PencilIcon size={12} />
                </button>
              ) : (
                <span className={`${chip} bg-[var(--shapeiro-tint-brand)] text-[var(--shapeiro-tint-brand-ink)]`} data-testid="member-goal">{goalText}</span>
              ))}
            </div>
            <p className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-[var(--shapeiro-ink-muted)]">
              {contact.map((c, i) => <span key={i} className="inline-flex items-center gap-1.5">{i > 0 && <span aria-hidden>·</span>}{c}</span>)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {showSell && (
            <Link href={sellHref} className={`${actionLink} bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]`} data-testid="member-sell">
              <TicketIcon size={15} /> {lastClosed ? copy.reactivate : copy.sellPlan}
            </Link>
          )}
          {canAssess && (
            <Link href={newAssessmentHref} data-testid="member-new-assessment"
              className={`${actionLink} ${showSell ? 'border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)] hover:bg-[var(--shapeiro-hover)]' : 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]'}`}>
              <ClipboardIcon size={15} /> {pc.newAssessment}
            </Link>
          )}
          {canWrite && (
            <Button variant="secondary" leftIcon={<PencilIcon size={14} />} onClick={() => setEditing(true)} data-testid="member-edit">{copy.edit}</Button>
          )}
        </div>
      </header>

      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}

      <nav role="tablist" aria-label={pc.tabsLabel} className="flex w-full gap-1 overflow-x-auto rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-tray)] p-1 sm:w-fit">
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => go(t)} data-testid={`member-tab-${t}`}
            className={`h-9 shrink-0 rounded-full px-4 text-[13px] font-medium transition-colors ${tab === t ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
            {pc.tabs[t]}
          </button>
        ))}
      </nav>

      <div role="tabpanel" className="flex flex-col gap-4">
        {tab === 'resumo' && <OverviewTab detail={detail.data} data={profile} goal={goal} actionFor={actionFor} onTab={go} />}
        {tab === 'corpo' && <BodyTab detail={detail.data} data={profile} goal={goal} canAssess={canAssess} onNotice={setNotice} />}
        {tab === 'treino' && <TrainingTab detail={detail.data} data={profile} name={name} onNotice={setNotice} />}
        {tab === 'financeiro' && (
          <>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              <FocusCard className="xl:col-span-5" eyebrow={copy.accessTitle} title={access.allowed ? copy.allowed : copy.denied} subtitle={access.reason}
                art={access.allowed ? 'kettlebell' : 'stopwatch'} icon={<TicketIcon size={18} />}>
                <dl className="grid grid-cols-2 gap-4 border-t border-[var(--shapeiro-focus-border)] pt-4 text-[13px]">
                  <div>
                    <dt className="text-[var(--shapeiro-focus-muted)]">{copy.planLabel}</dt>
                    <dd className="mt-1 font-medium text-[var(--shapeiro-focus-ink)]">{access.planName ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[var(--shapeiro-focus-muted)]">{copy.dueLabel}</dt>
                    <dd className="mt-1 font-medium tabular-nums text-[var(--shapeiro-focus-ink)]">{brDate(access.dueDate)}</dd>
                  </div>
                </dl>
              </FocusCard>

              <Panel className="xl:col-span-7" testId="member-subscriptions">
                <PanelHead icon={<TicketIcon size={16} />} title={copy.subscriptionsTitle}
                  action={showSell ? (
                    <Link href={sellHref} className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--shapeiro-ink)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--shapeiro-card)]">
                      <PlusIcon size={13} /> {lastClosed ? copy.reactivate : copy.sellPlan}
                    </Link>
                  ) : undefined} />
                {subscriptions.length === 0 ? <Empty text={copy.noSubscriptions} /> : (
                  <ul className="flex flex-col gap-2">
                    {subscriptions.map((s) => {
                      const stz = tzOf(s.unitId);
                      const live = s.id === current?.id && ['ACTIVE', 'PAST_DUE', 'FROZEN'].includes(s.status);
                      const frozenOrScheduled = s.frozenUntil && new Date(s.frozenUntil).getTime() >= Date.now();
                      const closed = s.status === 'CANCELED' || s.status === 'EXPIRED';
                      return (
                        <li key={s.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-[16px] px-4 py-3 ${closed ? 'border border-[var(--shapeiro-border)]' : 'bg-[var(--shapeiro-field)]'}`} data-testid="subscription-row">
                          <div className="min-w-0">
                            <p className={`flex flex-wrap items-center gap-2 font-medium ${closed ? 'text-[var(--shapeiro-ink-muted)]' : 'text-[var(--shapeiro-ink)]'}`}>
                              {s.planName}
                              <StatusPill tone={s.status === 'ACTIVE' ? 'positive' : closed ? 'neutral' : 'warning'} showDot={false}>
                                {ptBR.ops.subscriptionStatus[s.status]}
                              </StatusPill>
                            </p>
                            <p className="mt-0.5 text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">
                              {formatCents(s.finalPriceCents)}
                              {s.discountCents > 0 && ` (${copy.discount} ${formatCents(s.discountCents)})`}
                              {' · '}{isoToBrDate(s.currentPeriodStart ?? s.startsAt, stz)} → {isoToBrDate(s.currentPeriodEnd, stz)}
                              {frozenOrScheduled && ` · ${ptBR.ops.subscriptionStatus.FROZEN}: ${isoToBrDate(s.frozenAt, stz)} → ${isoToBrDate(s.frozenUntil, stz)}`}
                            </p>
                          </div>
                          {live && (
                            <div className="flex flex-wrap gap-1.5">
                              {canSell && (frozenOrScheduled ? (
                                <Button variant="ghost" size="sm" leftIcon={<SnowflakeIcon size={14} />} onClick={() => setDialog({ kind: 'unfreeze', sub: s })}>{copy.unfreeze}</Button>
                              ) : (
                                <Button variant="ghost" size="sm" leftIcon={<SnowflakeIcon size={14} />} onClick={() => setDialog({ kind: 'freeze', sub: s })} data-testid="subscription-freeze">{copy.freeze}</Button>
                              ))}
                              {canCancel && (
                                <Button variant="ghost" size="sm" leftIcon={<XIcon size={14} />} onClick={() => setDialog({ kind: 'cancel', sub: s })} data-testid="subscription-cancel">{copy.cancel}</Button>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            </div>
            <MemberChargesCard memberId={member.id} today={todayIn(tz)} onChanged={(msg) => void done(msg)} />
          </>
        )}
        {tab === 'cadastro' && (
          <>
            <Panel testId="member-cadastro">
              <PanelHead icon={<UsersIcon size={16} />} title={pc.cadastro.title}
                action={canWrite ? <Button variant="ghost" size="sm" leftIcon={<PencilIcon size={14} />} onClick={() => setEditing(true)}>{copy.edit}</Button> : undefined} />
              <dl className="grid grid-flow-row-dense grid-cols-1 gap-2 sm:grid-cols-2">
                <Info label={pc.cadastro.phone} value={member.phone ? formatPhone(member.phone) : ptBR.common.notProvided} />
                <Info label={pc.cadastro.email} value={member.email || ptBR.common.notProvided} />
                <Info label={copy.document} value={member.documentNumber ? formatCpf(member.documentNumber) : ptBR.common.notProvided} />
                <Info label={copy.birthDate} value={member.birthDate ? `${brDate(member.birthDate)}${age !== null ? ` · ${fillTemplate(pc.age, { age })}` : ''}` : ptBR.common.notProvided} />
                {member.gender && <Info label={pc.cadastro.gender} value={ptBR.ops.assessments.sex[member.gender === 'FEMALE' ? 'FEMALE' : 'MALE']} />}
                {member.registrationCode && <Info label={pc.cadastro.code} value={member.registrationCode} />}
                {member.socialName && <Info label={pc.cadastro.social} value={member.socialName} />}
                <Info wide label={pc.cadastro.address} value={[member.addressLine1, member.addressLine2, member.neighborhood, [member.city, member.state].filter(Boolean).join(' - ')].filter(Boolean).join(', ') || ptBR.common.notProvided} />
                <Info label={pc.cadastro.emergency} value={[member.emergencyContactName, member.emergencyContactRelation, member.emergencyContactPhone ? formatPhone(member.emergencyContactPhone) : null].filter(Boolean).join(' · ') || ptBR.common.notProvided} />
                {member.legalGuardianName && <Info label={copy.guardian} value={member.legalGuardianName} />}
                {holder && <Info label={copy.holder} value={<Link className="underline underline-offset-2" href={`/admin/alunos/${holder.id}`}>{holder.fullName}</Link>} />}
                <Info label={pc.cadastro.marketing} value={member.marketingOptIn ? ptBR.ops.rules.yes : ptBR.ops.rules.no} />
                <Info wide label={pc.cadastro.health} value={member.healthNotes || pc.cadastro.none} tone={member.healthNotes ? 'alert' : undefined} />
                <Info wide label={pc.cadastro.notes} value={member.notes || pc.cadastro.none} />
              </dl>
            </Panel>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {!holder && (
                <Panel testId="member-dependents">
                  <PanelHead icon={<UsersIcon size={16} />} title={copy.dependents} hint={pc.cadastro.dependentsHint}
                    action={canWrite ? <Button variant="ghost" size="sm" leftIcon={<PlusIcon size={14} />} onClick={() => setAddingDependent(true)}>{pc.cadastro.addDependent}</Button> : undefined} />
                  {dependents.length === 0 ? <Empty text={pc.cadastro.noDependents} /> : (
                    <ul className="flex flex-col">
                      {dependents.map((d) => (
                        <li key={d.id} className="flex items-center gap-3 border-b border-[var(--shapeiro-border)] py-2 last:border-0">
                          <Avatar name={d.fullName} size={32} />
                          <Link className="text-[14px] font-medium text-[var(--shapeiro-ink)] hover:underline" href={`/admin/alunos/${d.id}`}>{d.fullName}</Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              )}
              {hasPermission(user, PERMISSIONS.ACCESS_CHECKIN) && <AccessCredentialsCard kind="member" personId={member.id} canEdit={canWrite} onNotice={setNotice} />}
              {hasPermission(user, PERMISSIONS.CONTRACTS_READ) && <MemberContractCard memberId={member.id} timeZone={tz} onNotice={setNotice} />}
              {hasPermission(user, PERMISSIONS.DOCUMENTS_READ) && <MemberCertificateCard memberId={member.id} memberName={name} timeZone={tz} onNotice={setNotice} />}
              {user?.enabledModules.includes('portals') && <MemberAppAccessCard memberId={member.id} onNotice={setNotice} />}
            </div>
            {canWrite && (
              <Panel tint={blocked ? 'rose' : 'plain'} testId="member-block">
                <PanelHead icon={<LockIcon size={16} />} title={blocked ? pc.cadastro.blockedTitle : pc.cadastro.blockTitle}
                  hint={blocked ? (member.blockedReason ? fillTemplate(pc.cadastro.blockedBecause, { reason: member.blockedReason }) : undefined) : pc.cadastro.blockHint}
                  action={<Button variant={blocked ? 'primary' : 'secondary'} size="sm" leftIcon={<LockIcon size={14} />} onClick={() => setDialog({ kind: 'block' })} data-testid="member-block-toggle">
                    {blocked ? copy.unblock : copy.block}
                  </Button>} />
              </Panel>
            )}
          </>
        )}
      </div>

      <MemberFormDrawer
        open={editing}
        member={member}
        onClose={() => setEditing(false)}
        onSaved={() => { setEditing(false); void done(ptBR.ops.memberForm.updated); }}
      />
      <MemberFormDrawer
        open={addingDependent}
        holder={{ id: member.id, fullName: member.fullName }}
        onClose={() => setAddingDependent(false)}
        onSaved={() => { setAddingDependent(false); void done(ptBR.ops.memberForm.created); }}
      />
      {progressProfile && (
        <Drawer open={objective} title={ptBR.ops.progress.profile.title} subtitle={name} closeLabel={ptBR.common.close} onClose={() => setObjective(false)}>
          {objective && (
            <ObjectiveForm memberId={member.id} data={progressProfile} onCancel={() => setObjective(false)}
              onSaved={(msg) => { setObjective(false); setNotice(msg); profile.progress.reload(); }} />
          )}
        </Drawer>
      )}

      {dialog?.kind === 'block' && (
        <BlockDialog blocked={blocked} name={member.fullName} memberId={member.id} onCancel={() => setDialog(null)}
          onDone={() => void done(blocked ? copy.unblock : copy.block)} />
      )}
      {dialog?.kind === 'freeze' && rules.data && (
        <FreezeDialog sub={dialog.sub} rules={rules.data.values} timeZone={tzOf(dialog.sub.unitId)}
          onCancel={() => setDialog(null)} onDone={(msg) => void done(msg)} />
      )}
      {dialog?.kind === 'unfreeze' && (
        <UnfreezeDialog sub={dialog.sub} onCancel={() => setDialog(null)} onDone={(msg) => void done(msg)} />
      )}
      {dialog?.kind === 'cancel' && rules.data && (
        <CancelDialog sub={dialog.sub} rules={rules.data.values} timeZone={tzOf(dialog.sub.unitId)}
          onCancel={() => setDialog(null)} onDone={(msg) => void done(msg)} />
      )}
    </>
  );
}

function Info({ label, value, wide, tone }: { label: string; value: React.ReactNode; wide?: boolean; tone?: 'alert' }) {
  return (
    <div className={`flex min-w-0 flex-col gap-0.5 rounded-[14px] px-3.5 py-2.5 ${tone === 'alert' ? 'bg-[var(--shapeiro-tint-rose)]' : 'bg-[var(--shapeiro-field)]'} ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className={`text-[12px] ${tone === 'alert' ? 'text-[var(--shapeiro-tint-rose-ink)]' : 'text-[var(--shapeiro-ink-muted)]'}`}>{label}</dt>
      <dd className="break-words text-[14px] font-medium text-[var(--shapeiro-ink)]">{value}</dd>
    </div>
  );
}

function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setPending(true); setError(null);
    try { await fn(); } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };
  return { pending, error, run, setError };
}

function BlockDialog({ blocked, name, memberId, onCancel, onDone }: {
  blocked: boolean; name: string; memberId: string; onCancel: () => void; onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const action = useAction();
  return (
    <ConfirmDialog
      open
      title={fillTemplate(blocked ? copy.unblockTitle : copy.blockTitle, { name })}
      description={<Input label={copy.blockReason} placeholder={copy.blockReasonPlaceholder} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="block-reason" />}
      confirmLabel={copy.confirm}
      cancelLabel={copy.keep}
      tone={blocked ? 'default' : 'danger'}
      loading={action.pending}
      error={action.error}
      onCancel={onCancel}
      onConfirm={() => {
        if (!reason.trim()) { action.setError(ptBR.validation.required); return; }
        void action.run(async () => {
        await membersApi.setBlock(memberId, !blocked, reason.trim());
        onDone();
        });
      }}
    />
  );
}

function FreezeDialog({ sub, rules, timeZone, onCancel, onDone }: {
  sub: Sub; rules: BusinessRuleValues; timeZone?: string; onCancel: () => void; onDone: (message: string) => void;
}) {
  const today = todayIn(timeZone);
  const [startsAt, setStartsAt] = useState(today);
  const [endsAt, setEndsAt] = useState(addDaysTo(today, rules.freezeMinDaysPerRequest - 1));
  const [reason, setReason] = useState('');
  const action = useAction();
  const days = startsAt && endsAt && endsAt >= startsAt ? daysBetweenInclusive(startsAt, endsAt) : 0;
  return (
    <ConfirmDialog
      open
      title={copy.freezeTitle}
      description={
        <div className="flex flex-col gap-3">
          <p>{fillTemplate(copy.freezeDescription, { min: rules.freezeMinDaysPerRequest, max: rules.freezeMaxDaysPerYear, requests: rules.freezeMaxRequestsPerYear })}</p>
          <div className="grid grid-cols-2 gap-3">
            <Input type="date" label={copy.freezeStart} min={today} value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            <Input type="date" label={copy.freezeEnd} min={startsAt} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} hint={fillTemplate(copy.freezeDays, { days })} />
          </div>
          <Input label={copy.freezeReason} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="freeze-reason" />
        </div>
      }
      confirmLabel={copy.confirm}
      cancelLabel={copy.keep}
      loading={action.pending}
      error={action.error}
      onCancel={onCancel}
      onConfirm={() => void action.run(async () => {
        const res = await subscriptionsApi.freeze(sub.id, { startsAt, endsAt, reason: reason.trim() });
        onDone(fillTemplate(copy.freezeDone, { days: res.freezeDays }));
      })}
    />
  );
}

function UnfreezeDialog({ sub, onCancel, onDone }: { sub: Sub; onCancel: () => void; onDone: (message: string) => void }) {
  const [reason, setReason] = useState('');
  const action = useAction();
  return (
    <ConfirmDialog
      open
      title={copy.unfreezeTitle}
      description={
        <div className="flex flex-col gap-3">
          <p>{copy.unfreezeDescription}</p>
          <Input label={copy.unfreezeReason} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      }
      confirmLabel={copy.confirm}
      cancelLabel={copy.keep}
      loading={action.pending}
      error={action.error}
      onCancel={onCancel}
      onConfirm={() => void action.run(async () => {
        const res = await subscriptionsApi.unfreeze(sub.id, reason.trim());
        onDone(fillTemplate(copy.unfreezeDone, { days: res.returnedDays }));
      })}
    />
  );
}

function CancelDialog({ sub, rules, timeZone, onCancel, onDone }: {
  sub: Sub; rules: BusinessRuleValues; timeZone?: string; onCancel: () => void; onDone: (message: string) => void;
}) {
  const [reasonCode, setReasonCode] = useState(rules.cancellationReasons[0]?.code ?? '');
  const [reasonText, setReasonText] = useState('');
  const action = useAction();
  const selected = rules.cancellationReasons.find((r) => r.code === reasonCode);
  return (
    <ConfirmDialog
      open
      title={copy.cancelTitle}
      tone="danger"
      description={
        <div className="flex flex-col gap-3">
          <p>{copy.cancelDescription}</p>
          <Select label={copy.cancelReason} value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} data-testid="cancel-reason">
            {rules.cancellationReasons.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
          </Select>
          {selected?.requiresText && <Input label={copy.cancelText} value={reasonText} onChange={(e) => setReasonText(e.target.value)} />}
        </div>
      }
      confirmLabel={copy.confirm}
      cancelLabel={copy.keep}
      loading={action.pending}
      error={action.error}
      onCancel={onCancel}
      onConfirm={() => void action.run(async () => {
        const res = await subscriptionsApi.cancel(sub.id, { reasonCode, ...(reasonText.trim() ? { reasonText: reasonText.trim() } : {}) });
        let message = copy.cancelDone;
        if (res.accessUntil) message += fillTemplate(copy.cancelAccessUntil, { date: isoToBrDate(res.accessUntil, timeZone) });
        if (res.earlyTerminationFeeCents > 0) message += fillTemplate(copy.cancelFee, { fee: formatCents(res.earlyTerminationFeeCents) });
        onDone(message);
      })}
    />
  );
}
