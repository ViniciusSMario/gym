'use client';

import { useCallback } from 'react';
import type { WorkoutSession } from '@shapeiro/contracts';
import { ChevronDownIcon, InnerCard } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { memberApi } from '../../lib/member-api';
import { isoToBrDate } from '../../lib/ops-format';
import { useApiResource } from '../../lib/use-api-resource';
import { useMemberSession } from './member-session';
import { MemberHeading } from './member-shell';
import { dayTitle } from './member-today-view';

const copy = ptBR.memberApp.history;
const kg = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

/** "10 × 20 kg · 9 × 22,5 kg" — séries sem carga ficam só com as repetições. */
export function setsLine(sets: ReadonlyArray<{ reps: number; loadKg: number | null }>): string {
  return sets.map((s) => (s.loadKg === null ? `${s.reps}` : `${s.reps} × ${kg(s.loadKg)} kg`)).join(' · ');
}

function byExercise(session: WorkoutSession) {
  const groups = new Map<string, { name: string; sets: WorkoutSession['sets'] }>();
  for (const s of session.sets) {
    const group = groups.get(s.exerciseId) ?? { name: s.exerciseName, sets: [] };
    group.sets.push(s);
    groups.set(s.exerciseId, group);
  }
  return [...groups.entries()];
}

/** Treinos feitos, do mais novo para o mais antigo; tocar abre as séries. */
export function MemberSessionsList() {
  const { profile } = useMemberSession();
  const loader = useCallback((signal?: AbortSignal) => memberApi.sessions(20, signal), []);
  const { data } = useApiResource(loader, [], true);
  if (!data?.items.length) return null; // a frequência, logo acima, já diz que não há treinos
  return (
    <section className="flex flex-col gap-2" data-testid="member-history">
      <MemberHeading>{copy.title}</MemberHeading>
      <InnerCard padding="none" className="divide-y divide-[var(--shapeiro-border)]">
        {data.items.map((s) => (
          <details key={s.id} className="group" data-testid="member-history-item">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-medium text-[var(--shapeiro-ink)]">{dayTitle({ label: s.dayLabel, name: s.dayName })}</span>
                <span className="block text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">
                  {[isoToBrDate(s.performedAt, profile?.academy.timezone), fillTemplate(copy.sets, { count: s.sets.length }),
                    s.volumeKg > 0 ? fillTemplate(copy.volume, { kg: kg(Math.round(s.volumeKg)) }) : null].filter(Boolean).join(' · ')}
                </span>
              </span>
              <ChevronDownIcon size={16} className="shrink-0 text-[var(--shapeiro-ink-muted)] transition-transform group-open:rotate-180" />
            </summary>
            <div className="flex flex-col gap-2 px-4 pb-4 text-[13px]">
              {byExercise(s).map(([id, g]) => (
                <div key={id}>
                  <p className="text-[var(--shapeiro-ink)]">{g.name}</p>
                  <p className="tabular-nums text-[var(--shapeiro-ink-muted)]">{setsLine(g.sets)}</p>
                </div>
              ))}
              {s.notes && <p className="text-[var(--shapeiro-ink-soft)]">{s.notes}</p>}
            </div>
          </details>
        ))}
      </InnerCard>
    </section>
  );
}
