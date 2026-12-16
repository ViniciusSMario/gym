'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { WodDetail, WodResult } from '@shapeiro/contracts';
import { BandCard, Button, ChevronLeftIcon, ConfirmDialog, InnerCard, PencilIcon, PlusIcon, TrophyIcon, TvIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { crossfitApi } from '../../lib/api-crossfit';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard } from '../admin-shell';
import { FormAlert } from '../admin/form-alert';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { useSession } from '../session-provider';
import { CrossfitModuleOff, useCrossfitEnabled } from './crossfit-view';
import { ResultDrawer } from './result-drawer';
import { WodFormDrawer } from './wod-form-drawer';
import { weekdayOf, wodSummary } from './wod-format';

const copy = ptBR.ops.crossfit;
const d = copy.detail;
const heading = 'font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]';

const MEDAL: Record<number, string> = { 1: '#E0A733', 2: '#AAB2BD', 3: '#C08457' };

/** Medalhão de posição: ouro/prata/bronze no pódio, número neutro no resto. */
function RankMedal({ rank }: { rank: number | null }) {
  const medal = rank ? MEDAL[rank] : undefined;
  return (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full font-display text-[15px] font-bold tabular-nums"
      style={medal ? { background: medal, color: '#1b1b1f', boxShadow: '0 1px 2px rgba(0,0,0,0.18)' }
        : { background: 'var(--shapeiro-field)', color: 'var(--shapeiro-ink-soft)' }}>
      {rank ?? '—'}
    </span>
  );
}

export function DivisionBadge({ division }: { division: WodResult['division'] }) {
  return (
    <span className={`inline-flex h-5 items-center rounded-full px-2 text-[11px] font-semibold ${
      division === 'RX' ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'border border-[var(--shapeiro-border-strong)] text-[var(--shapeiro-ink)]'}`}>
      {copy.division[division]}
    </span>
  );
}

export function PrBadge() {
  return (
    <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--shapeiro-field)] px-2 text-[11px] font-semibold text-[var(--shapeiro-ink)]" title={d.prHint}>
      <TrophyIcon size={12} /> {d.pr}
    </span>
  );
}

export function WodDetailView({ wodId, created }: { wodId: string; created: boolean }) {
  const router = useRouter();
  const { user } = useSession();
  const canRead = hasPermission(user, PERMISSIONS.WORKOUTS_READ);
  const canWrite = hasPermission(user, PERMISSIONS.WORKOUTS_WRITE) && (user?.trainingAreas.crossfit ?? false);
  const enabled = useCrossfitEnabled();
  const loader = useCallback((signal?: AbortSignal) => crossfitApi.get(wodId, signal), [wodId]);
  const resource = useApiResource(loader, [wodId], canRead && enabled);
  const [local, setLocal] = useState<WodDetail | null>(null);
  const [notice, setNotice] = useState<string | null>(created ? copy.form.created : null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<null | 'new' | WodResult>(null);
  const [removing, setRemoving] = useState<null | 'wod' | WodResult>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (resource.data) setLocal(resource.data); }, [resource.data]);
  useEffect(() => { if (created) router.replace(`/admin/crossfit/${wodId}`, { scroll: false }); }, [created, router, wodId]);

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.WORKOUTS_READ} />;
  if (!enabled) return <CrossfitModuleOff />;
  if (resource.error) return <AdminErrorState error={resource.error} onRetry={resource.reload} />;
  const wod = local;
  if (!wod) return <AdminLoadingState />;

  const removingResult = removing && removing !== 'wod' ? removing : null;

  function confirmRemove() {
    if (!removing || !wod) return;
    setBusy(true); setError(null);
    const target = removing;
    const action = target === 'wod'
      ? crossfitApi.remove(wod.id).then(() => router.push(`/admin/crossfit?dia=${wod.date}`))
      : crossfitApi.removeResult(wod.id, target.id).then(setLocal);
    action.catch((err: unknown) => setError(apiErrorFeedback(err).message)).finally(() => { setBusy(false); setRemoving(null); });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <Link href={`/admin/crossfit?dia=${wod.date}`} className="inline-flex w-fit items-center gap-1 text-[13px] font-medium text-[var(--shapeiro-ink-muted)] hover:text-[var(--shapeiro-ink)]">
          <ChevronLeftIcon size={14} /> {d.back}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-[26px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]" data-testid="wod-heading">{wod.title}</h1>
            <p className="text-[14px] text-[var(--shapeiro-ink-muted)]" data-testid="wod-summary">
              {weekdayOf(wod.date)} {brDate(wod.date)} · {wodSummary(wod)} · {copy.score[wod.scoreType]}
              {wod.createdByName ? ` · ${fillTemplate(d.createdBy, { name: wod.createdByName })}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Link href={`/admin/crossfit/${wod.id}/tv`} data-testid="wod-tv"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--shapeiro-ink)] px-4 text-[13px] font-medium text-[var(--shapeiro-card)] hover:opacity-90">
              <TvIcon size={15} /> {d.tv}
            </Link>
            {canWrite && <Button variant="secondary" size="sm" leftIcon={<PencilIcon size={14} />} onClick={() => setEditing(true)} data-testid="wod-edit">{d.edit}</Button>}
            {canWrite && <Button variant="ghost" size="sm" onClick={() => setRemoving('wod')}>{d.remove}</Button>}
          </div>
        </div>
      </div>
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}
      {error && <FormAlert message={error} />}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-4">
          <InnerCard className="flex flex-col gap-2" data-testid="wod-rx">
            <h2 className={heading}>{d.rxTitle}{wod.benchmarkName ? ` · ${wod.benchmarkName}` : ''}</h2>
            <p className="whitespace-pre-line text-[15px] leading-relaxed text-[var(--shapeiro-ink)]">{wod.description}</p>
          </InnerCard>
          {wod.scaledDescription && (
            <InnerCard className="flex flex-col gap-2" data-testid="wod-scaled-card">
              <h2 className={heading}>{d.scaledTitle}</h2>
              <p className="whitespace-pre-line text-[14px] leading-relaxed text-[var(--shapeiro-ink)]">{wod.scaledDescription}</p>
            </InnerCard>
          )}
          {wod.notes && (
            <InnerCard className="flex flex-col gap-2">
              <h2 className={heading}>{d.notesTitle}</h2>
              <p className="whitespace-pre-line text-[13px] text-[var(--shapeiro-ink-muted)]">{wod.notes}</p>
            </InnerCard>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <BandCard className="flex flex-col gap-3" data-testid="wod-ranking">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={heading}>{d.ranking}</h2>
              {canWrite && <Button variant="primary" size="sm" leftIcon={<PlusIcon size={14} />} onClick={() => setResult('new')} data-testid="result-add">{d.addResult}</Button>}
            </div>
            {wod.results.length === 0 ? <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{d.noResults}</p> : (
              <ol className="flex flex-col gap-1.5" data-testid="ranking-list">
                {wod.results.map((r) => {
                  const onPodium = r.rank === 1 || r.rank === 2 || r.rank === 3;
                  return (
                    <li key={r.id} data-testid="ranking-row"
                      className={`flex items-center gap-3 rounded-[14px] border px-3 py-2.5 ${onPodium ? '' : 'border-[var(--shapeiro-border)]'}`}
                      style={onPodium ? { borderColor: `color-mix(in srgb, ${MEDAL[r.rank!]} 45%, transparent)`, backgroundColor: `color-mix(in srgb, ${MEDAL[r.rank!]} 10%, var(--shapeiro-card))` } : undefined}>
                      <RankMedal rank={r.rank ?? null} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[var(--shapeiro-ink)]">{r.memberName}</span>
                          <DivisionBadge division={r.division} />
                          {r.isPr && <PrBadge />}
                          {r.firstTime && <span className="text-[11px] text-[var(--shapeiro-ink-muted)]">{d.firstTime}</span>}
                        </div>
                        {r.notes && <p className="truncate text-[12px] text-[var(--shapeiro-ink-muted)]">{r.notes}</p>}
                      </div>
                      <span className="shrink-0 font-display text-[20px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{r.score}</span>
                      {canWrite && (
                        <div className="flex shrink-0 items-center">
                          <Button variant="ghost" size="sm" onClick={() => setResult(r)} aria-label={`${d.editResult}: ${r.memberName}`}>{d.editResult}</Button>
                          <Button variant="ghost" size="sm" onClick={() => setRemoving(r)} aria-label={`${d.removeResult}: ${r.memberName}`}>{d.removeResult}</Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </BandCard>

          {wod.benchmarkName && wod.benchmarkBoard.length > 0 && (
            <BandCard className="flex flex-col gap-2" data-testid="benchmark-board">
              <h2 className={heading}>{fillTemplate(d.board, { name: wod.benchmarkName })}</h2>
              <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(d.boardHint, { count: wod.benchmarkTimes })}</p>
              <ol className="flex flex-col gap-1.5 tabular-nums">
                {wod.benchmarkBoard.map((b) => (
                  <li key={b.memberId} className="flex items-center gap-3 rounded-[12px] px-2 py-1.5 odd:bg-[var(--shapeiro-field)]/60">
                    <RankMedal rank={b.rank} />
                    <span className="min-w-0 flex-1 truncate font-medium text-[var(--shapeiro-ink)]">{b.memberName}</span>
                    <DivisionBadge division={b.division} />
                    <span className="hidden w-20 text-right text-[12px] text-[var(--shapeiro-ink-muted)] sm:inline">{brDate(b.date)}</span>
                    <span className="w-24 shrink-0 text-right font-display text-[17px] font-semibold text-[var(--shapeiro-ink)]">{b.score}</span>
                  </li>
                ))}
              </ol>
            </BandCard>
          )}
        </div>
      </div>

      <WodFormDrawer open={editing} date={wod.date} wod={wod} onClose={() => setEditing(false)}
        onSaved={(saved) => { setEditing(false); setLocal(saved); setNotice(copy.form.saved); }} />
      <ResultDrawer open={result !== null} wod={wod} editing={result && result !== 'new' ? result : null} onClose={() => setResult(null)}
        onSaved={(detail) => { setResult(null); setLocal(detail); }} />
      <ConfirmDialog open={removing !== null} tone="danger" loading={busy} onCancel={() => setRemoving(null)} onConfirm={confirmRemove}
        title={removingResult ? `${d.removeResult}: ${removingResult.memberName}` : d.removeTitle}
        description={removingResult ? removingResult.score : fillTemplate(d.removeText, { count: wod.resultCount })}
        confirmLabel={removing === 'wod' ? d.remove : d.removeResult} />
    </div>
  );
}
