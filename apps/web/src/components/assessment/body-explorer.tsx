'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { BODY_REGIONS, mannequinEntry, PHOTO_POSES, REGION_SITES } from '@shapeiro/contracts';
import type { Assessment, BodyRegion, BodySite, MannequinLook } from '@shapeiro/contracts';
import { ChevronRightIcon, ClipboardIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { assessmentPhotoSrc } from '../../lib/api-assessments';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate } from '../../lib/ops-format';
import { Panel, PanelHead } from '../home/home-parts';
import { MannequinStudio } from '../mannequin/mannequin-studio';
import { REGION_FIT_SITE } from '../../lib/mannequin/core';
import { EvolutionChart, type ChartSeries } from './evolution-chart';


const copy = ptBR.ops.assessments;
const num = (v: number, digits = 1) => v.toLocaleString('pt-BR', { maximumFractionDigits: digits });
const signed = (v: number, digits = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v), digits)}`;
const SIDED = /_(RIGHT|LEFT)$/;

export const linkButtonClass = 'inline-flex h-10 items-center gap-2 rounded-full bg-[var(--shapeiro-ink)] px-4 text-[14px] font-medium text-[var(--shapeiro-card)] transition-opacity hover:opacity-90';

/** Medidas de uma região, agrupadas em pares direito/esquerdo quando é membro. */
function regionRows(region: BodyRegion): Array<{ key: string; label: string; right?: BodySite; left?: BodySite; single?: BodySite }> {
  const sites = REGION_SITES[region];
  if (!SIDED.test(region)) return sites.map((site) => ({ key: site, label: copy.site[site], single: site }));
  return sites.map((site) => {
    const base = site.replace(SIDED, '') as keyof typeof copy.pair;
    return { key: base, label: copy.pair[base], right: `${base}_RIGHT` as BodySite, left: `${base}_LEFT` as BodySite };
  });
}

function Stat({ label, value, delta, testId }: { label: string; value: string | null; delta?: string | null; testId?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-3 py-2.5" data-testid={testId}>
      <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{label}</span>
      <span className="text-[17px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{value ?? '—'}</span>
      {delta && <span className="text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">{delta}</span>}
    </div>
  );
}

/** Manequim 3D com as regiões: toca numa parte do corpo e vê as medidas, a diferença e a evolução dela. */
export function BodyExplorer({ latest, compare, chronological, look }: {
  latest: Assessment; compare: Assessment | null; chronological: Assessment[]; look: MannequinLook;
}) {
  const [selected, setSelected] = useState<BodyRegion | null>(null);
  // o manequim vai da avaliação comparada até a mais recente
  const upToLatest = useMemo(() => chronological.slice(0, chronological.findIndex((a) => a.id === latest.id) + 1), [chronological, latest.id]);
  const entries = useMemo(() => upToLatest.map(mannequinEntry), [upToLatest]);
  const beforeIndex = compare ? Math.max(0, upToLatest.findIndex((a) => a.id === compare.id)) : entries.length - 1;
  const selectedValue = selected ? latest.measurements[REGION_FIT_SITE[selected]] : undefined;
  const tapeLabel = selected && selectedValue !== undefined ? `${copy.region[selected]} · ${num(selectedValue)} cm` : null;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]">
      <Panel className="gap-3" testId="body-explorer">
        <MannequinStudio entries={entries} look={look} beforeIndex={beforeIndex} selected={selected} onSelect={setSelected} tapeLabel={tapeLabel} />
        <p className="text-[11px] text-[var(--shapeiro-ink-muted)]">{copy.sideNote}</p>
      </Panel>

      <Panel className="gap-3" testId="region-panel">
        <div aria-live="polite">
          {selected ? (
            <div className="flex flex-col gap-3">
              <button type="button" onClick={() => setSelected(null)} className="w-fit text-[12px] font-medium text-[var(--shapeiro-ink-muted)] hover:text-[var(--shapeiro-ink)]" data-testid="region-back">
                ← {copy.regionsTitle}
              </button>
              <RegionDetail region={selected} latest={latest} compare={compare} chronological={chronological} />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <PanelHead title={copy.regionsTitle} />
              <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                {BODY_REGIONS.map((region) => {
                  const site = REGION_SITES[region].find((s) => latest.measurements[s] !== undefined);
                  const value = site ? latest.measurements[site] : undefined;
                  const before = site && compare ? compare.measurements[site] : undefined;
                  return (
                    <li key={region}>
                      <button type="button" onClick={() => setSelected(region)} data-testid={`region-${region}`}
                        className="flex w-full items-center justify-between gap-2 rounded-[12px] bg-[var(--shapeiro-field)] px-3 py-2 text-left text-[13px] text-[var(--shapeiro-ink)] transition-colors hover:bg-[var(--shapeiro-hover)]">
                        <span>{copy.region[region]}</span>
                        <span className="flex items-baseline gap-1.5 tabular-nums">
                          {value !== undefined && before !== undefined && value !== before && (
                            <span className="text-[11px] text-[var(--shapeiro-ink-muted)]">{signed(value - before)}</span>
                          )}
                          <span className="font-medium">{value !== undefined ? `${num(value)} cm` : <span className="font-normal text-[var(--shapeiro-ink-muted)]">{copy.noValue}</span>}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}

/** Fotos da avaliação, lado a lado com as da comparada quando houver. */
export function PhotoCompare({ latest, compare }: { latest: Assessment; compare: Assessment | null }) {
  if (latest.photos.length === 0 && !(compare && compare.photos.length > 0)) return null;
  return (
    <Panel className="gap-3">
      <PanelHead title={compare ? copy.photosCompare : copy.photosTitle} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {PHOTO_POSES.map((pose) => {
          const now = latest.photos.find((p) => p.pose === pose);
          const before = compare?.photos.find((p) => p.pose === pose);
          if (!now && !before) return null;
          return (
            <figure key={pose} className="flex flex-col gap-1.5">
              <figcaption className="text-[12px] font-medium text-[var(--shapeiro-ink-muted)]">{copy.pose[pose]}</figcaption>
              <div className={`grid gap-1.5 ${compare ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {compare && <PhotoBox url={before?.url} caption={brDate(compare.assessedOn)} />}
                <PhotoBox url={now?.url} caption={brDate(latest.assessedOn)} />
              </div>
            </figure>
          );
        })}
      </div>
    </Panel>
  );
}

/** Lista das avaliações, da mais nova para a mais antiga; cada uma abre o laudo. */
export function AssessmentHistory({ items }: { items: Assessment[] }) {
  return (
    <Panel className="gap-2">
      <PanelHead icon={<ClipboardIcon size={16} />} title={copy.history} hint={fillTemplate(copy.historyCount, { count: items.length })} />
      <ul className="flex flex-col" data-testid="assessment-history">
        {items.map((a, i) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--shapeiro-border)] py-2.5 text-[13px] last:border-0">
            <div className="flex min-w-0 items-center gap-3">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-semibold tabular-nums ${i === 0
                ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]'}`}>{items.length - i}</span>
              <div className="min-w-0">
                <p className="font-medium tabular-nums text-[var(--shapeiro-ink)]">{brDate(a.assessedOn)}</p>
                <p className="truncate text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">
                  {[a.weightKg !== null ? `${num(a.weightKg, 2)} kg` : null,
                    a.composition.bodyFatPercent !== null ? fillTemplate(copy.fatShort, { value: num(a.composition.bodyFatPercent) }) : null,
                    a.assessedByName ? fillTemplate(copy.by, { name: a.assessedByName }) : null].filter(Boolean).join(' · ')}
                </p>
              </div>
            </div>
            <Link href={`/admin/avaliacoes/${a.id}`} className="inline-flex items-center gap-1 rounded-full border border-[var(--shapeiro-border)] px-3 py-1.5 text-[12px] font-medium text-[var(--shapeiro-ink)] hover:bg-[var(--shapeiro-hover)]">
              {copy.openSheet} <ChevronRightIcon size={13} />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function PhotoBox({ url, caption }: { url?: string; caption: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-[10px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url ? <img src={assessmentPhotoSrc(url)} alt={caption} className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">—</span>}
      </div>
      <span className="text-center text-[11px] tabular-nums text-[var(--shapeiro-ink-muted)]">{caption}</span>
    </div>
  );
}

function RegionDetail({ region, latest, compare, chronological }: {
  region: BodyRegion; latest: Assessment; compare: Assessment | null; chronological: Assessment[];
}) {
  const hasData = (site?: BodySite) => Boolean(site) && chronological.some((a) => a.measurements[site!] !== undefined);
  const rows = regionRows(region).filter((row) => hasData(row.single) || hasData(row.right) || hasData(row.left));
  const dates = chronological.map((a) => a.assessedOn);
  const value = (a: Assessment | null, site?: BodySite) => (a && site ? a.measurements[site] ?? null : null);
  const change = (site?: BodySite) => {
    const now = value(latest, site); const before = value(compare, site);
    return now !== null && before !== null ? `${signed(now - before)} cm` : null;
  };
  const series = (row: ReturnType<typeof regionRows>[number]): ChartSeries[] => (row.single
    ? [{ key: row.single, label: row.label, color: 'var(--shapeiro-brand-primary)', values: chronological.map((a) => value(a, row.single)) }]
    : [
      { key: 'R', label: copy.right, color: 'var(--shapeiro-series-1)', values: chronological.map((a) => value(a, row.right)) },
      { key: 'L', label: copy.left, color: 'var(--shapeiro-series-2)', values: chronological.map((a) => value(a, row.left)) },
    ]);

  return (
    <div className="flex flex-col gap-4" data-testid={`region-detail-${region}`}>
      <h2 className="font-display text-[19px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.region[region]}</h2>
      {rows.length === 0 && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.regionEmpty}</p>}
      {rows.map((row) => {
        const chart = series(row);
        const r = value(latest, row.right); const l = value(latest, row.left);
        return (
          <div key={row.key} className="flex flex-col gap-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              {row.single ? (
                <Stat label={row.label} value={value(latest, row.single) !== null ? `${num(value(latest, row.single)!)} cm` : null} delta={change(row.single)} />
              ) : (
                <>
                  <Stat label={`${row.label} — ${copy.right}`} value={r !== null ? `${num(r)} cm` : null} delta={change(row.right)} />
                  <Stat label={`${row.label} — ${copy.left}`} value={l !== null ? `${num(l)} cm` : null} delta={change(row.left)} />
                </>
              )}
            </div>
            {r !== null && l !== null && (
              <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(copy.sideDiff, { value: num(Math.abs(r - l)) })}</p>
            )}
            {chart.some((s) => s.values.some((v) => v !== null)) && (
              <>
                <EvolutionChart title={`${row.label} — ${copy.evolution}`} dates={dates} series={chart} unit="cm" />
                <details className="text-[12px] text-[var(--shapeiro-ink-muted)]">
                  <summary className="cursor-pointer select-none">{copy.table.show}</summary>
                  <table className="mt-2 w-full text-left tabular-nums">
                    <thead><tr><th className="py-1 font-medium">{copy.table.date}</th>{chart.map((s) => <th key={s.key} className="py-1 font-medium">{row.single ? copy.table.value : s.label}</th>)}</tr></thead>
                    <tbody>
                      {dates.map((d, i) => (
                        <tr key={d + i} className="border-t border-[var(--shapeiro-border)]">
                          <td className="py-1">{brDate(d)}</td>
                          {chart.map((s) => <td key={s.key} className="py-1 text-[var(--shapeiro-ink)]">{s.values[i] === null ? '—' : `${num(s.values[i]!)} cm`}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
