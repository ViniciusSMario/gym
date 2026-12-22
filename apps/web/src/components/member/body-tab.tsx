'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BODY_SITES, defaultMannequinLook, evolutionTone } from '@shapeiro/contracts';
import type { Assessment, AssessmentSex, EvolutionMetric, MemberDetail, WorkoutGoal } from '@shapeiro/contracts';
import { ActivityIcon, ChartIcon, GymArt, PlusIcon, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { addDaysTo, brDate } from '../../lib/ops-format';
import { AssessmentHistory, BodyExplorer, PhotoCompare } from '../assessment/body-explorer';
import { EvolutionChart } from '../assessment/evolution-chart';
import { Panel, PanelHead, bigNumber } from '../home/home-parts';
import { GoalsPanel } from '../progress/member-progress-view';
import { COMPOSITION, Delta, deltaUnit, firstLast, num, withUnit } from './parts';
import type { MemberProfileData } from './use-member-profile';

const copy = ptBR.ops.memberProfile;
const e = copy.evolution;
const ac = ptBR.ops.assessments;

const TILE = [
  { key: 'weight', tint: 'bg-[var(--shapeiro-tint-dark)] text-[var(--shapeiro-tint-dark-ink)]', ink: 'text-[var(--shapeiro-tint-dark-muted)]', testId: 'stat-weight', digits: 2 },
  { key: 'bodyFat', tint: 'bg-[var(--shapeiro-tint-brand)]', ink: 'text-[var(--shapeiro-tint-brand-ink)]', testId: 'stat-bodyfat', digits: 1 },
  { key: 'leanMass', tint: 'bg-[var(--shapeiro-tint-sand)]', ink: 'text-[var(--shapeiro-tint-sand-ink)]', testId: 'stat-lean', digits: 1 },
  { key: 'fatMass', tint: 'bg-[var(--shapeiro-card)] border border-[var(--shapeiro-border)]', ink: 'text-[var(--shapeiro-ink-muted)]', testId: 'stat-fat', digits: 1 },
] as const;

type Row = { key: string; metric: EvolutionMetric; label: string; unit: string; digits: number; pick: (a: Assessment) => number | null };

/**
 * Aba Corpo e evolução: a avaliação mais recente comparada com outra (por padrão a anterior),
 * o manequim com as regiões, a evolução da composição, a tabela de perdas e ganhos, as fotos,
 * as metas e o histórico. Tudo do corpo num lugar só.
 */
export function BodyTab({ detail, data, goal, canAssess, onNotice }: {
  detail: MemberDetail; data: MemberProfileData; goal: WorkoutGoal | null; canAssess: boolean; onNotice: (message: string) => void;
}) {
  const goalsChanged = (message?: string) => { if (message) onNotice(message); data.progress.reload(); };
  const { items, chronological } = data;
  const [compareId, setCompareId] = useState<string | null | undefined>(undefined);
  const latest = items[0] ?? null;
  const newHref = `/admin/avaliacoes/nova?aluno=${detail.member.id}`;

  if (!data.assessments.data) return <Panel className="min-h-[320px] animate-pulse"><span className="sr-only">{ptBR.common.loading}</span></Panel>;
  if (!latest) {
    return (
      <div className="flex flex-col gap-4">
        <Panel className="items-center py-10 text-center" testId="body-empty">
          <GymArt name="pulse" size={88} strokeWidth={1.6} className="text-[var(--shapeiro-ink-muted)] opacity-70" />
          <h2 className="font-display text-[21px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{ac.emptyTitle}</h2>
          <p className="max-w-md text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.body.empty}</p>
          {canAssess && (
            <Link href={newHref} className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--shapeiro-ink)] px-4 text-[14px] font-medium text-[var(--shapeiro-card)]">
              <PlusIcon size={15} /> {copy.body.start}
            </Link>
          )}
        </Panel>
        {data.canTrain && data.progress.data && <GoalsPanel memberId={detail.member.id} data={data.progress.data} onChanged={goalsChanged} />}
      </div>
    );
  }

  const compare: Assessment | null = compareId === undefined ? items[1] ?? null : items.find((a) => a.id === compareId) ?? null;
  const sex: AssessmentSex = latest.sex ?? (detail.member.gender === 'FEMALE' ? 'FEMALE' : 'MALE');
  const dates = chronological.map((a) => a.assessedOn);
  const rows: Row[] = [
    ...COMPOSITION.map((c) => ({ key: c.key, metric: c.key as EvolutionMetric, label: copy.transform[c.key], unit: c.unit, digits: 1, pick: c.pick })),
    { key: 'bmi', metric: 'bmi', label: ac.stats.bmi, unit: '', digits: 1, pick: (a) => a.composition.bmi },
    { key: 'whr', metric: 'waistHip', label: ac.stats.whr, unit: '', digits: 2, pick: (a) => a.composition.waistHipRatio },
    ...BODY_SITES.map((site) => ({ key: site, metric: site as EvolutionMetric, label: ac.site[site], unit: 'cm', digits: 1, pick: (a: Assessment) => a.measurements[site] ?? null })),
  ];
  const table = rows.map((row) => ({ row, fl: firstLast(chronological, row.pick) })).filter((r) => r.fl !== null);

  return (
    <div className="flex flex-col gap-4">
      <Panel testId="body-latest">
        <PanelHead icon={<ActivityIcon size={16} />}
          title={<span data-testid="assessment-latest">{fillTemplate(ac.latest, { date: brDate(latest.assessedOn) })}</span>}
          hint={[latest.assessedByName ? fillTemplate(ac.by, { name: latest.assessedByName }) : null,
            fillTemplate(copy.body.next, { date: brDate(addDaysTo(latest.assessedOn, data.rules.reassessmentIntervalDays)) })].filter(Boolean).join(' · ')}
          action={(
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/admin/avaliacoes/${latest.id}`} className="inline-flex h-9 items-center rounded-full border border-[var(--shapeiro-border)] px-3.5 text-[13px] font-medium text-[var(--shapeiro-ink)] hover:bg-[var(--shapeiro-hover)]" data-testid="body-open-sheet">
                {ac.openSheet}
              </Link>
              {canAssess && (
                <Link href={newHref} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--shapeiro-ink)] px-3.5 text-[13px] font-medium text-[var(--shapeiro-card)]">
                  <PlusIcon size={14} /> {copy.newAssessment}
                </Link>
              )}
            </div>
          )} />
        {items.length > 1 && (
          <div className="w-full max-w-[260px]">
            <Select label={ac.compareWith} value={compare?.id ?? ''} onChange={(ev) => setCompareId(ev.target.value || null)} data-testid="assessment-compare">
              <option value="">{ac.noCompare}</option>
              {items.slice(1).map((a) => <option key={a.id} value={a.id}>{brDate(a.assessedOn)}</option>)}
            </Select>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {TILE.map((t) => {
            const c = COMPOSITION.find((x) => x.key === t.key)!;
            const now = c.pick(latest);
            const before = compare ? c.pick(compare) : null;
            const change = now !== null && before !== null ? now - before : null;
            return (
              <div key={t.key} className={`flex min-w-0 flex-col gap-1.5 rounded-[20px] p-4 ${t.tint}`} data-testid={t.testId}>
                <span className={`text-[12px] font-medium ${t.ink}`}>{copy.transform[t.key]}</span>
                <span className={`${bigNumber} text-[30px]`}>{now !== null ? withUnit(now, c.unit, t.digits) : '—'}</span>
                <span className="min-h-[22px] text-[12px]">
                  {change !== null
                    ? <><Delta value={change} unit={deltaUnit(c.unit)} tone={evolutionTone(t.key, change, goal)} pill /> <span className={t.ink}>{fillTemplate(copy.body.vs, { date: brDate(compare!.assessedOn) })}</span></>
                    : <span className={t.ink}>{compare ? ac.noValue : ''}</span>}
                </span>
              </div>
            );
          })}
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
          {latest.composition.bmi !== null && <Fact label={ac.stats.bmi} value={num(latest.composition.bmi)} />}
          {latest.composition.waistHipRatio !== null && <Fact label={ac.stats.whr} value={num(latest.composition.waistHipRatio, 2)} />}
          {latest.heightCm !== null && <Fact label={copy.body.height} value={`${num(latest.heightCm)} cm`} />}
        </dl>
      </Panel>

      <BodyExplorer latest={latest} compare={compare} chronological={chronological} look={detail.mannequinLook ?? defaultMannequinLook(sex)} />

      {chronological.length > 1 ? (
        <>
          <Panel testId="evolution-composition">
            <PanelHead icon={<ChartIcon size={16} />} title={e.compositionTitle} hint={fillTemplate(copy.transform.subtitle, { date: brDate(dates[0]), count: chronological.length })} />
            <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
              {COMPOSITION.map((c) => {
                const values = chronological.map(c.pick);
                if (!values.some((v) => v !== null)) return null;
                return <EvolutionChart key={c.key} title={copy.transform[c.key]} dates={dates} unit={c.unit}
                  series={[{ key: c.key, label: copy.transform[c.key], color: 'var(--shapeiro-brand-primary)', values }]} />;
              })}
            </div>
          </Panel>
          {table.length > 0 && (
            <Panel testId="evolution-table">
              <PanelHead title={e.tableTitle} />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-[13px] tabular-nums">
                  <thead className="text-[12px] text-[var(--shapeiro-ink-muted)]">
                    <tr>
                      <th className="py-2 pr-3 font-medium">{e.measure}</th>
                      <th className="py-2 pr-3 font-medium">{e.first}<span className="block font-normal">{brDate(dates[0])}</span></th>
                      <th className="py-2 pr-3 font-medium">{e.last}<span className="block font-normal">{brDate(dates[dates.length - 1])}</span></th>
                      <th className="py-2 pr-3 font-medium">{e.change}</th>
                      <th className="py-2 font-medium">{e.previous}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {table.map(({ row, fl }) => {
                      const change = fl!.last - fl!.first;
                      const du = deltaUnit(row.unit);
                      return (
                        <tr key={row.key} className="border-t border-[var(--shapeiro-border)]">
                          <td className="py-2 pr-3 text-[var(--shapeiro-ink)]">{row.label}</td>
                          <td className="py-2 pr-3 text-[var(--shapeiro-ink-soft)]">{withUnit(fl!.first, row.unit, row.digits)}</td>
                          <td className="py-2 pr-3 font-medium text-[var(--shapeiro-ink)]">{withUnit(fl!.last, row.unit, row.digits)}</td>
                          <td className="py-2 pr-3">{fl!.lastIndex > fl!.firstIndex ? <Delta value={change} unit={du} digits={row.digits} tone={evolutionTone(row.metric, change, goal)} pill /> : '—'}</td>
                          <td className="py-2">{fl!.prev !== null ? <Delta value={fl!.last - fl!.prev} unit={du} digits={row.digits} tone={evolutionTone(row.metric, fl!.last - fl!.prev, goal)} /> : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}
        </>
      ) : (
        <Panel tint="sand" art="stopwatch" testId="evolution-composition">
          <PanelHead title={e.compositionTitle} />
          <p className="max-w-lg text-[13px] text-[var(--shapeiro-tint-sand-ink)]">{e.compositionEmpty}</p>
        </Panel>
      )}

      <PhotoCompare latest={latest} compare={compare} />
      {data.canTrain && data.progress.data && <GoalsPanel memberId={detail.member.id} data={data.progress.data} onChanged={goalsChanged} />}
      <AssessmentHistory items={items} />
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-[var(--shapeiro-ink-muted)]">{label}</dt>
      <dd className="font-medium tabular-nums text-[var(--shapeiro-ink)]">{value}</dd>
    </div>
  );
}
