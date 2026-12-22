'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PERMISSIONS } from '@shapeiro/contracts';
import { BandCard, Button, ChevronLeftIcon, ChevronRightIcon, EmptyState, InnerCard, PlusIcon, TimerIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { crossfitApi } from '../../lib/api-crossfit';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, todayIn } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { useSession } from '../session-provider';
import { WodFormDrawer } from './wod-form-drawer';
import { addDaysIso, mondayOfIso, weekdayOf, wodSummary } from './wod-format';

const copy = ptBR.ops.crossfit;
const heading = 'font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]';

/** Aviso quando o módulo está desligado, com atalho para Módulos (quem pode ligar). */
export function CrossfitModuleOff() {
  const { user } = useSession();
  return (
    <InnerCard className="flex flex-col items-start gap-3" data-testid="crossfit-module-off">
      <span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink)]"><TimerIcon size={18} /></span>
      <h2 className={heading}>{copy.moduleOff.title}</h2>
      <p className="max-w-prose text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.moduleOff.text}</p>
      {hasPermission(user, PERMISSIONS.ORGANIZATION_READ) && (
        <Link href="/admin/modulos" className="inline-flex h-9 items-center rounded-full bg-[var(--shapeiro-ink)] px-4 text-[13px] font-medium text-[var(--shapeiro-card)]">
          {copy.moduleOff.action}
        </Link>
      )}
    </InnerCard>
  );
}

export function useCrossfitEnabled(): boolean {
  const { user } = useSession();
  return Boolean(user?.enabledModules.includes('crossfit'));
}

export function CrossfitView({ initialDay }: { initialDay: string | null }) {
  const router = useRouter();
  const { user } = useSession();
  const canRead = hasPermission(user, PERMISSIONS.WORKOUTS_READ);
  const canWrite = hasPermission(user, PERMISSIONS.WORKOUTS_WRITE) && (user?.trainingAreas.crossfit ?? false);
  const enabled = useCrossfitEnabled();
  const [day, setDay] = useState(initialDay ?? todayIn());
  const [creating, setCreating] = useState(false);
  const monday = mondayOfIso(day);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i)), [monday]);
  const loader = useCallback((signal?: AbortSignal) => crossfitApi.list(days[0]!, days[6]!, signal), [days]);
  const week = useApiResource(loader, [days[0]], canRead && enabled);

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.WORKOUTS_READ} />;
  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <h1 className="font-display text-[26px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.title}</h1>
      {enabled && canWrite && <Button variant="primary" leftIcon={<PlusIcon size={14} />} onClick={() => setCreating(true)} data-testid="wod-new">{copy.newWod}</Button>}
    </div>
  );
  if (!enabled) return <div className="flex flex-col gap-5">{header}<CrossfitModuleOff /></div>;
  if (week.error) return <AdminErrorState error={week.error} onRetry={week.reload} />;
  if (!week.data) return <AdminLoadingState />;

  const today = week.data.today;
  const items = week.data.items;
  const ofDay = items.filter((w) => w.date === day);
  const go = (iso: string) => { setDay(iso); router.replace(`/admin/crossfit?dia=${iso}`, { scroll: false }); };

  return (
    <div className="flex flex-col gap-5">
      {header}
      <BandCard className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => go(addDaysIso(day, -7))} aria-label={copy.prevWeek}><ChevronLeftIcon size={16} /></Button>
            <Button variant="ghost" size="sm" onClick={() => go(addDaysIso(day, 7))} aria-label={copy.nextWeek}><ChevronRightIcon size={16} /></Button>
            <span className="ml-1 text-[14px] font-medium tabular-nums text-[var(--shapeiro-ink)]">{brDate(days[0])} – {brDate(days[6])}</span>
          </div>
          {day !== today && <Button variant="secondary" size="sm" onClick={() => go(today)}>{copy.today}</Button>}
        </div>
        <div className="grid grid-cols-7 gap-1.5" role="group" aria-label={copy.title} data-testid="wod-week">
          {days.map((iso) => {
            const count = items.filter((w) => w.date === iso).length;
            const selected = iso === day;
            return (
              <button key={iso} type="button" onClick={() => go(iso)} aria-pressed={selected} data-testid={`wod-day-${iso}`}
                aria-label={`${weekdayOf(iso)} ${brDate(iso)}${count ? ` — ${count} WOD` : ''}`}
                className={`flex flex-col items-center gap-0.5 rounded-[var(--shapeiro-radius-control)] border px-1 py-2 text-center transition-colors ${
                  selected ? 'border-[var(--shapeiro-ink)] bg-[var(--shapeiro-card)]' : 'border-transparent hover:bg-[var(--shapeiro-hover)]'}`}>
                <span className={`text-[11px] ${iso === today ? 'font-semibold text-[var(--shapeiro-ink)]' : 'text-[var(--shapeiro-ink-muted)]'}`}>{weekdayOf(iso)}</span>
                <span className="text-[15px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{iso.slice(8, 10)}</span>
                <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${count ? 'bg-[var(--shapeiro-brand-primary)]' : 'bg-transparent'}`} />
              </button>
            );
          })}
        </div>
      </BandCard>

      {ofDay.length === 0 ? (
        <InnerCard>
          <EmptyState art="kettlebell" title={copy.noWod} description={copy.noWodHint}
            action={enabled && canWrite ? <Button variant="secondary" leftIcon={<PlusIcon size={14} />} onClick={() => setCreating(true)}>{copy.newWod}</Button> : undefined} />
        </InnerCard>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {ofDay.map((w) => (
            <InnerCard key={w.id} className="flex flex-col gap-3" data-testid="wod-card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className={heading}>{w.title}</h2>
                  <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">
                    {wodSummary(w)}{w.benchmarkName ? ` · ${copy.benchmark}` : ''} · {fillTemplate(copy.results, { count: w.resultCount })}
                  </p>
                </div>
                <Link href={`/admin/crossfit/${w.id}`} className="inline-flex h-8 items-center rounded-full px-3 text-[13px] font-medium text-[var(--shapeiro-ink)] hover:bg-[var(--shapeiro-hover)]"
                  data-testid="wod-open">{copy.open}</Link>
              </div>
              <p className="whitespace-pre-line text-[14px] leading-relaxed text-[var(--shapeiro-ink)]">{w.description}</p>
            </InnerCard>
          ))}
        </div>
      )}

      <WodFormDrawer open={creating} date={day} wod={null} onClose={() => setCreating(false)}
        onSaved={(saved) => { setCreating(false); router.push(`/admin/crossfit/${saved.id}?criado=1`); }} />
    </div>
  );
}
