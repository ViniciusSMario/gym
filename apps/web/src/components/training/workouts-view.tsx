'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { WorkoutGoal, WorkoutPlanSummary } from '@shapeiro/contracts';
import { BandCard, CardArt, ClipboardIcon, EmptyState, GymArt, Pagination, PlusIcon, SearchIcon, StatusPill, Switch, type GymArtName, type MachineName } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { workoutsApi } from '../../lib/api-workouts';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, isoToBrDate } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { useAdminShell } from '../admin-shell';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { useDebounced } from '../ops/members-view';
import { useSession } from '../session-provider';

const copy = ptBR.ops.workouts;
const PAGE_SIZE = 20;
type Scope = 'templates' | 'members';

export function validityText(plan: { startsOn: string | null; endsOn: string | null }): string | null {
  if (plan.startsOn && plan.endsOn) return fillTemplate(copy.validity, { start: brDate(plan.startsOn), end: brDate(plan.endsOn) });
  if (plan.startsOn) return fillTemplate(copy.validFrom, { start: brDate(plan.startsOn) });
  if (plan.endsOn) return fillTemplate(copy.validUntil, { end: brDate(plan.endsOn) });
  return null;
}

export function WorkoutsView() {
  const { user } = useSession();
  const { refreshTick } = useAdminShell();
  const canRead = hasPermission(user, PERMISSIONS.WORKOUTS_READ);
  const canWrite = hasPermission(user, PERMISSIONS.WORKOUTS_WRITE) && (user?.trainingAreas.workouts ?? false);
  const [scope, setScope] = useState<Scope>('templates');
  // professor começa pelo que é dele; dono/gestor pela academia inteira (ADR-025)
  const [owner, setOwner] = useState<'mine' | 'all'>(user?.role.code === 'INSTRUCTOR' ? 'mine' : 'all');
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const q = useDebounced(search);
  useEffect(() => setPage(1), [q, scope, archived, owner]);

  const loader = useCallback(
    (signal?: AbortSignal) => workoutsApi.list({ scope, owner, q: q || undefined, status: archived ? 'ARCHIVED' : 'ACTIVE', page, pageSize: PAGE_SIZE }, signal),
    [scope, owner, q, archived, page],
  );
  const plans = useApiResource(loader, [scope, owner, q, archived, page, refreshTick], canRead);
  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.WORKOUTS_READ} />;

  const data = plans.data;
  const pages = data ? Math.max(1, data.meta.totalPages) : 1;
  const newButton = canWrite ? (
    <Link href="/admin/treinos/novo" data-testid="open-create-template"
      className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--shapeiro-ink)] px-4 text-[14px] font-medium text-[var(--shapeiro-card)] transition-opacity hover:opacity-90">
      <PlusIcon size={15} /> {copy.newTemplate}
    </Link>
  ) : null;

  const tab = (value: Scope, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={scope === value}
      onClick={() => { setScope(value); setSearch(''); setArchived(false); }}
      className={`h-9 rounded-full px-4 text-[13px] font-medium transition-colors ${scope === value
        ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]'
        : 'text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}
      data-testid={`workouts-tab-${value}`}
    >
      {label}
    </button>
  );

  return (
    <>
      <AdminPageHeader title={copy.title} actions={newButton} />
      <BandCard>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" className="flex gap-1 rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] p-1">
            {tab('templates', copy.tabTemplates)}
            {tab('members', copy.tabMembers)}
          </div>
          <div role="tablist" aria-label={copy.title} className="flex gap-1 text-[13px]">
            {(['mine', 'all'] as const).map((o) => (
              <button key={o} type="button" role="tab" aria-selected={owner === o} onClick={() => setOwner(o)} data-testid={`workouts-owner-${o}`}
                className={`h-8 rounded-full px-3 font-medium transition-colors ${owner === o
                  ? 'bg-[var(--shapeiro-tint-brand)] text-[var(--shapeiro-tint-brand-ink)]'
                  : 'text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
                {(scope === 'templates' ? copy.ownerTemplates : copy.ownerMembers)[o]}
              </button>
            ))}
          </div>
          {scope === 'members' && (
            <label className="flex items-center gap-2 text-[13px] text-[var(--shapeiro-ink-soft)]">
              <Switch label={copy.showArchived} checked={archived} onCheckedChange={setArchived} />
              {copy.showArchived}
            </label>
          )}
        </div>
        <label className="flex h-11 items-center gap-2.5 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 focus-within:border-[var(--shapeiro-border-strong)]">
          <SearchIcon size={16} className="shrink-0 text-[var(--shapeiro-ink-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={scope === 'templates' ? copy.searchTemplates : copy.searchMembers}
            aria-label={scope === 'templates' ? copy.searchTemplates : copy.searchMembers}
            className="h-full w-full bg-transparent text-[14px] text-[var(--shapeiro-ink)] outline-none placeholder:text-[var(--shapeiro-ink-muted)]"
          />
        </label>

        {plans.loading && !data ? (
          <AdminLoadingState variant="table" />
        ) : plans.error ? (
          <AdminErrorState error={plans.error} onRetry={() => void plans.reload()} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            title={scope === 'templates' ? copy.emptyTemplatesTitle : copy.emptyMembersTitle}
            description={owner === 'mine' ? (scope === 'templates' ? copy.emptyMineTemplates : copy.emptyMineMembers)
              : scope === 'templates' ? copy.emptyTemplatesDescription : copy.emptyMembersDescription}
            icon={<ClipboardIcon size={20} />}
            action={scope === 'templates' && canWrite ? (
              <Link href="/admin/treinos/novo" data-testid="open-create-template-empty"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--shapeiro-ink)] px-4 text-[14px] font-medium text-[var(--shapeiro-card)] transition-opacity hover:opacity-90">
                <PlusIcon size={15} /> {copy.newTemplate}
              </Link>
            ) : null}
          />
        ) : (
          <>
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="workouts-list">
              {data.items.map((plan) => <PlanCard key={plan.id} plan={plan} />)}
            </ul>
            <Pagination page={page} pages={pages} onPage={setPage} />
          </>
        )}
      </BandCard>
    </>
  );
}

export const GOAL_LOOK: Record<WorkoutGoal, { art: GymArtName; machine: MachineName; tint: string; ink: string }> = {
  HYPERTROPHY: { art: 'dumbbell', machine: 'dumbbell', tint: 'var(--shapeiro-tint-brand)', ink: 'var(--shapeiro-tint-brand-ink)' },
  WEIGHT_LOSS: { art: 'rope', machine: 'treadmill', tint: 'var(--shapeiro-tint-sand)', ink: 'var(--shapeiro-tint-sand-ink)' },
  STRENGTH: { art: 'barbell', machine: 'benchPress', tint: 'var(--shapeiro-tint-brand)', ink: 'var(--shapeiro-tint-brand-ink)' },
  CONDITIONING: { art: 'stopwatch', machine: 'rower', tint: 'var(--shapeiro-tint-sand)', ink: 'var(--shapeiro-tint-sand-ink)' },
  CROSSFIT: { art: 'kettlebell', machine: 'box', tint: 'var(--shapeiro-tint-brand)', ink: 'var(--shapeiro-tint-brand-ink)' },
  MOBILITY: { art: 'rings', machine: 'rings', tint: 'var(--shapeiro-tint-sand)', ink: 'var(--shapeiro-tint-sand-ink)' },
  HEALTH: { art: 'pulse', machine: 'bike', tint: 'var(--shapeiro-tint-sand)', ink: 'var(--shapeiro-tint-sand-ink)' },
};

function PlanCard({ plan }: { plan: WorkoutPlanSummary }) {
  const look = GOAL_LOOK[plan.goal];
  const validity = validityText(plan);
  return (
    <li>
      <Link
        href={`/admin/treinos/${plan.id}`}
        className="relative isolate flex h-full flex-col gap-3 overflow-hidden rounded-[var(--shapeiro-radius-card)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-4 transition-[border-color,background-color] duration-150 hover:border-[var(--shapeiro-border-strong)] hover:bg-[var(--shapeiro-hover)]"
        data-testid="workout-card"
      >
        <span className="pointer-events-none absolute inset-0 -z-10" style={{ color: look.ink }}><CardArt name={look.machine} width={120} lineOpacity={0.5} /></span>
        <div className="flex items-start justify-between gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full" style={{ background: look.tint, color: look.ink }}>
            <GymArt name={look.art} size={22} strokeWidth={4} />
          </span>
          <div className="min-w-0 flex-1">
            {plan.memberName && <p className="truncate text-[12px] font-medium text-[var(--shapeiro-ink-muted)]">{plan.memberName}</p>}
            <p className="text-[15px] font-medium leading-snug text-[var(--shapeiro-ink)]">{plan.name}</p>
          </div>
          {plan.status === 'ARCHIVED' && <StatusPill tone="warning">{copy.archived}</StatusPill>}
          {plan.isTemplate && !plan.shared && (
            <StatusPill tone="neutral" showDot={false}>{plan.createdByMe ? copy.privateTag : fillTemplate(copy.privateOf, { name: plan.createdByName ?? '—' })}</StatusPill>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5 text-[12px]">
          <span className="rounded-full px-2.5 py-1 font-medium" style={{ background: look.tint, color: look.ink }}>{copy.goal[plan.goal]}</span>
          <span className="rounded-full bg-[var(--shapeiro-field)] px-2.5 py-1 text-[var(--shapeiro-ink-soft)]">{copy.level[plan.level]}</span>
        </div>
        <p className="mt-auto text-[12px] text-[var(--shapeiro-ink-muted)]">
          {fillTemplate(copy.days, { labels: plan.dayLabels.join(' · ') })} · {fillTemplate(copy.exerciseCount, { count: plan.exerciseCount })}
          {plan.createdByName && !plan.createdByMe && <><br />{fillTemplate(copy.by, { name: plan.createdByName })}</>}
          {validity && <><br />{validity}</>}
          {!plan.isTemplate && (
            <><br />{plan.lastSessionAt ? fillTemplate(copy.lastSession, { date: isoToBrDate(plan.lastSessionAt) }) : copy.neverTrained}</>
          )}
        </p>
      </Link>
    </li>
  );
}
