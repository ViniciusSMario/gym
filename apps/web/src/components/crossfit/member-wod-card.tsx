'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import { TimerIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { crossfitApi } from '../../lib/api-crossfit';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate } from '../../lib/ops-format';
import { useApiResource } from '../../lib/use-api-resource';
import { Empty, Panel, PanelHead } from '../home/home-parts';
import { useCrossfitEnabled } from './crossfit-view';
import { DivisionBadge, PrBadge } from './wod-detail-view';

const copy = ptBR.ops.crossfit.member;

/** Benchmarks (melhor marca) e últimos WODs do aluno, na aba Treino da ficha. Só com o módulo ligado. */
export function MemberWodCard({ memberId }: { memberId: string }) {
  const enabled = useCrossfitEnabled();
  const loader = useCallback((signal?: AbortSignal) => crossfitApi.memberHistory(memberId, signal), [memberId]);
  const history = useApiResource(loader, [memberId], enabled);
  if (!enabled || !history.data) return null;
  const { benchmarks, recent } = history.data;

  return (
    <Panel testId="member-wod-card">
      <PanelHead icon={<TimerIcon size={16} />} title={copy.title} hint={copy.hint} />
      {benchmarks.length === 0 && recent.length === 0 && <Empty text={copy.none} />}
      <div className="grid gap-5 xl:grid-cols-2">
        {benchmarks.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-[13px] font-medium text-[var(--shapeiro-ink-muted)]">{copy.benchmarks}</h3>
            <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)] text-[14px] tabular-nums" data-testid="member-benchmarks">
              {benchmarks.map((b) => (
                <li key={`${b.name}-${b.scoreType}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span className="flex-1 font-medium text-[var(--shapeiro-ink)]">{b.name}</span>
                  <DivisionBadge division={b.bestDivision} />
                  <span className="font-semibold text-[var(--shapeiro-ink)]">{b.best}</span>
                  <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{brDate(b.bestDate)} · {fillTemplate(copy.times, { count: b.times })}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {recent.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-[13px] font-medium text-[var(--shapeiro-ink-muted)]">{copy.recent}</h3>
            <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)] text-[14px] tabular-nums" data-testid="member-recent-wods">
              {recent.map((r) => (
                <li key={r.wodId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <Link href={`/admin/crossfit/${r.wodId}`} className="flex-1 font-medium text-[var(--shapeiro-ink)] underline-offset-4 hover:underline">{r.title}</Link>
                  <DivisionBadge division={r.division} />
                  {r.isPr && <PrBadge />}
                  <span className="font-semibold text-[var(--shapeiro-ink)]">{r.score}</span>
                  <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">
                    {brDate(r.date)}{r.rank !== null ? ` · ${fillTemplate(copy.place, { rank: r.rank, total: r.participants })}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Panel>
  );
}
