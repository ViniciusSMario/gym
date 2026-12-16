'use client';

import { BODY_SITES, bmiCategory, evolutionTone, vitalSignsAlerts, waistHipRisk } from '@shapeiro/contracts';
import type { Assessment, BodySite, EvolutionMetric, SkinfoldSite, WorkoutGoal } from '@shapeiro/contracts';
import { AlertCircleIcon, GymArt } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { assessmentPhotoSrc } from '../../lib/api-assessments';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate } from '../../lib/ops-format';
import { ShapeiroMark } from '../brand/shapeiro-mark';
import { Delta, num } from '../member/parts';

const copy = ptBR.ops.assessments;
const s = copy.sheet;
const f = copy.form;

const label = 'text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--shapeiro-ink-muted)]';
const h3 = 'font-display text-[16px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]';

function Field({ title, value, wide }: { title: string; value: string; wide?: boolean }) {
  return (
    <div className={`flex flex-col gap-1 ${wide ? 'col-span-2' : ''}`}>
      <span className={label}>{title}</span>
      <span className="border-b border-dashed border-[var(--shapeiro-border-strong)] pb-1 text-[14px] font-medium text-[var(--shapeiro-ink)]">{value}</span>
    </div>
  );
}

type Row = { key: string; name: string; metric: EvolutionMetric; prev: number | null; now: number | null; unit: string; digits?: number; extra?: React.ReactNode };

/** Tabela de três colunas: anterior, atual e a diferença colorida pelo objetivo do aluno. */
function CompareTable({ rows, hasPrevious, goal, groupOf }: {
  rows: Row[]; hasPrevious: boolean; goal: WorkoutGoal | null; groupOf?: (row: Row) => string | null;
}) {
  return (
    <table className="w-full table-fixed border-collapse text-[13.5px]">
      <thead>
        <tr className={`border-y border-[var(--shapeiro-ink)] text-left ${label}`}>
          <th className="py-2 pr-2">{s.columns.measure}</th>
          {hasPrevious && <th className="w-[22%] py-2 pr-2 text-right">{s.columns.previous}</th>}
          <th className="w-[22%] py-2 pr-2 text-right">{s.columns.current}</th>
          {hasPrevious && <th className="w-[24%] py-2 text-right">{s.columns.change}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => {
          const group = groupOf?.(row) ?? null;
          const showGroup = group && group !== (i > 0 ? groupOf?.(rows[i - 1]!) : null);
          const delta = row.prev !== null && row.now !== null ? row.now - row.prev : null;
          const fmt = (v: number | null) => (v === null ? '—' : `${num(v, row.digits ?? 1)}${row.unit === '%' ? '%' : row.unit ? ` ${row.unit}` : ''}`);
          return [
            showGroup ? (
              <tr key={`${row.key}-g`}><td colSpan={4} className={`pb-1 pt-3 ${label}`}>{group}</td></tr>
            ) : null,
            <tr key={row.key} className="border-b border-dashed border-[var(--shapeiro-border-strong)]" data-testid={`sheet-row-${row.key}`}>
              <td className="py-2 pr-2 text-[var(--shapeiro-ink-soft)]">{row.name}{row.extra}</td>
              {hasPrevious && <td className="py-2 pr-2 text-right tabular-nums text-[var(--shapeiro-ink-muted)]">{fmt(row.prev)}</td>}
              <td className="py-2 pr-2 text-right font-semibold tabular-nums text-[var(--shapeiro-ink)]">{fmt(row.now)}</td>
              {hasPrevious && (
                <td className="py-2 text-right text-[12.5px]">
                  {delta === null ? <span className="text-[var(--shapeiro-ink-muted)]">—</span>
                    : <Delta value={delta} unit={row.unit === '%' ? 'p.p.' : row.unit} digits={row.digits ?? 1} tone={evolutionTone(row.metric, delta, goal)} />}
                </td>
              )}
            </tr>,
          ];
        })}
      </tbody>
    </table>
  );
}

function Highlight({ title, value, unit, prev, metric, goal, digits = 1, note, testId }: {
  title: string; value: number | null; unit: string; prev: number | null; metric: EvolutionMetric; goal: WorkoutGoal | null; digits?: number; note?: string | null; testId: string;
}) {
  const delta = value !== null && prev !== null ? value - prev : null;
  return (
    <div className="flex flex-col gap-1 rounded-[18px] border border-[var(--shapeiro-border)] px-4 py-3" data-testid={testId}>
      <span className={label}>{title}</span>
      <span className="[font-family:var(--shapeiro-font-numeric)] text-[32px] font-bold leading-none tabular-nums text-[var(--shapeiro-ink)]">
        {value === null ? '—' : num(value, digits)}<span className="ml-1 text-[14px] text-[var(--shapeiro-ink-muted)]">{value === null ? '' : unit}</span>
      </span>
      <span className="min-h-[18px] text-[12px]">
        {delta !== null && <Delta value={delta} unit={unit === '%' ? 'p.p.' : unit} digits={digits} tone={evolutionTone(metric, delta, goal)} />}
        {note && <span className="ml-1.5 text-[var(--shapeiro-ink-muted)]">{note}</span>}
      </span>
    </div>
  );
}

const SITE_GROUP: Record<string, string> = {
  NECK: f.trunk, SHOULDERS: f.trunk, CHEST: f.trunk, WAIST: f.trunk, ABDOMEN: f.trunk, HIPS: f.trunk,
};
const groupOfSite = (site: string) => SITE_GROUP[site] ?? (/ARM|FOREARM/.test(site) ? f.upper : f.lower);

/** A avaliação como laudo: o que o aluno leva para casa e o professor imprime. */
export function AssessmentSheet({ assessment: a, previous: p, memberName, gymName, goal }: {
  assessment: Assessment; previous: Assessment | null; memberName: string; gymName: string; goal: WorkoutGoal | null;
}) {
  const c = a.composition;
  const pc = p?.composition ?? null;
  const bmiCat = bmiCategory(c.bmi);
  const risk = waistHipRisk(a.sex, c.waistHipRatio);
  const alerts = vitalSignsAlerts({ systolic: a.systolic, diastolic: a.diastolic, restingHeartRate: a.restingHeartRate, parq: a.anamnesis.parq });
  const parqYes = (a.anamnesis.parq ?? []).map((ans, i) => (ans ? i : -1)).filter((i) => i >= 0);

  const composition: Row[] = [
    { key: 'weight', name: copy.stats.weight, metric: 'weight', prev: p?.weightKg ?? null, now: a.weightKg, unit: 'kg' },
    { key: 'bodyFat', name: copy.stats.bodyFat, metric: 'bodyFat', prev: pc?.bodyFatPercent ?? null, now: c.bodyFatPercent, unit: '%' },
    { key: 'fatMass', name: copy.stats.fatMass, metric: 'fatMass', prev: pc?.fatMassKg ?? null, now: c.fatMassKg, unit: 'kg' },
    { key: 'leanMass', name: copy.stats.leanMass, metric: 'leanMass', prev: pc?.leanMassKg ?? null, now: c.leanMassKg, unit: 'kg' },
    { key: 'bmi', name: copy.stats.bmi, metric: 'bmi', prev: pc?.bmi ?? null, now: c.bmi, unit: '' },
    {
      key: 'whr', name: copy.stats.whr, metric: 'waistHip', prev: pc?.waistHipRatio ?? null, now: c.waistHipRatio, unit: '', digits: 2,
      extra: risk ? <span className={`mt-1 block w-fit whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${risk === 'HIGH' ? 'bg-[var(--shapeiro-accent-bg)] text-[var(--shapeiro-accent)]' : 'bg-[var(--shapeiro-positive-bg)] text-[var(--shapeiro-positive)]'}`}>{s.whrRisk[risk]}</span> : null,
    },
    { key: 'folds', name: s.skinfoldSum, metric: 'fatMass', prev: pc?.skinfoldSumMm ?? null, now: c.skinfoldSumMm, unit: 'mm' },
  ].filter((r) => r.now !== null || r.prev !== null) as Row[];

  const sites = BODY_SITES.filter((site) => a.measurements[site] !== undefined || p?.measurements[site] !== undefined);
  const perimeters: Row[] = sites.map((site: BodySite) => ({
    key: site, name: copy.site[site], metric: site, prev: p?.measurements[site] ?? null, now: a.measurements[site] ?? null, unit: 'cm',
  }));
  const foldSites = (Object.keys(copy.skinfold) as SkinfoldSite[]).filter((site) => a.skinfolds[site] !== undefined);
  const anamnesis: Array<[string, string | null]> = [
    [f.goals, a.anamnesis.goals], [f.injuries, a.anamnesis.injuries], [f.diseases, a.anamnesis.diseases],
    [f.medications, a.anamnesis.medications], [f.surgeries, a.anamnesis.surgeries],
    [f.activityLevel, a.anamnesis.activityLevel ? copy.activity[a.anamnesis.activityLevel] : null],
    [f.smoker, a.anamnesis.smoker === null ? null : a.anamnesis.smoker ? f.yes : f.no],
  ];
  const filled = anamnesis.filter(([, v]) => v);

  return (
    <article className="assessment-sheet relative isolate overflow-hidden rounded-[24px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-5 py-6 sm:px-9 sm:py-8 print:rounded-none print:border-0 print:p-0"
      data-testid="assessment-sheet">
      <span className="pointer-events-none absolute -bottom-10 -right-8 -z-10 text-[var(--shapeiro-tint-brand-ink)] print:hidden" style={{ opacity: 0.1 }}>
        <GymArt name="pulse" size={200} strokeWidth={1.4} />
      </span>

      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[var(--shapeiro-ink)] pb-4">
        <div className="flex items-center gap-3">
          <ShapeiroMark className="h-10 w-10 shrink-0 text-[var(--shapeiro-accent)]" />
          <div>
            <p className="font-display text-[18px] font-semibold leading-tight tracking-[-0.01em] text-[var(--shapeiro-ink)]">{gymName}</p>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--shapeiro-ink-muted)]">{s.eyebrow}</p>
          </div>
        </div>
        <div className="text-right">
          <p className="font-display text-[22px] font-semibold leading-tight tracking-[-0.01em] text-[var(--shapeiro-ink)]">{fillTemplate(f.editTitle, { date: brDate(a.assessedOn) })}</p>
          <span className="mt-1 inline-block rounded-full bg-[var(--shapeiro-tint-brand)] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--shapeiro-tint-brand-ink)]">
            {copy.protocol[a.protocol]}
          </span>
        </div>
      </header>

      <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        <Field title={s.member} value={memberName} wide />
        <Field title={s.age} value={a.age === null ? '—' : fillTemplate(s.years, { count: a.age })} />
        <Field title={s.sex} value={copy.sex[a.sex]} />
        <Field title={s.assessor} value={a.assessedByName ?? '—'} wide />
        <Field title={s.height} value={a.heightCm === null ? '—' : `${num(a.heightCm)} cm`} />
        <Field title={s.comparedWith} value={p ? brDate(p.assessedOn) : s.first} />
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4 print:grid-cols-4">
        <Highlight testId="sheet-weight" title={copy.stats.weight} value={a.weightKg} prev={p?.weightKg ?? null} unit="kg" metric="weight" goal={goal} />
        <Highlight testId="sheet-bodyfat" title={copy.stats.bodyFat} value={c.bodyFatPercent} prev={pc?.bodyFatPercent ?? null} unit="%" metric="bodyFat" goal={goal} />
        <Highlight testId="sheet-lean" title={copy.stats.leanMass} value={c.leanMassKg} prev={pc?.leanMassKg ?? null} unit="kg" metric="leanMass" goal={goal} />
        <Highlight testId="sheet-bmi" title={copy.stats.bmi} value={c.bmi} prev={pc?.bmi ?? null} unit="" metric="bmi" goal={goal} note={bmiCat ? s.bmiCategory[bmiCat] : null} />
      </div>

      {alerts.length > 0 && (
        <ul className="mt-5 flex flex-col gap-1.5" data-testid="sheet-alerts">
          {alerts.map((al) => (
            <li key={al.code} className={`flex items-start gap-2 rounded-[12px] px-3 py-2 text-[13px] ${al.tone === 'critical' ? 'bg-[var(--shapeiro-accent-bg)] text-[var(--shapeiro-accent)]' : 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]'}`}>
              <AlertCircleIcon size={15} className="mt-0.5 shrink-0" /> {copy.wizard.vital[al.code]}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-7 grid grid-cols-1 gap-8 lg:grid-cols-2 print:grid-cols-2">
        <section className="flex flex-col gap-6">
          {composition.length > 0 && (
            <div className="break-inside-avoid">
              <h3 className={`${h3} mb-2`}>{f.sections.composition}</h3>
              <CompareTable rows={composition} hasPrevious={Boolean(p)} goal={goal} />
            </div>
          )}
          <div className="break-inside-avoid">
            <h3 className={`${h3} mb-2`}>{s.vitals}</h3>
            <dl className="grid grid-cols-2 gap-3 text-[13.5px]">
              <div><dt className={label}>{s.heartRate}</dt><dd className="mt-0.5 font-semibold tabular-nums">{a.restingHeartRate === null ? '—' : `${a.restingHeartRate} bpm`}</dd></div>
              <div><dt className={label}>{s.bloodPressure}</dt><dd className="mt-0.5 font-semibold tabular-nums">{a.systolic === null && a.diastolic === null ? '—' : `${a.systolic ?? '—'}/${a.diastolic ?? '—'} mmHg`}</dd></div>
            </dl>
          </div>
          {foldSites.length > 0 && (
            <div className="break-inside-avoid">
              <h3 className={`${h3} mb-2`}>{f.skinfoldsTitle}</h3>
              <CompareTable hasPrevious={Boolean(p)} goal={goal} rows={foldSites.map((site) => ({
                key: `fold-${site}`, name: copy.skinfold[site], metric: 'fatMass', prev: p?.skinfolds[site] ?? null, now: a.skinfolds[site] ?? null, unit: 'mm',
              }))} />
            </div>
          )}
        </section>

        <section className="flex flex-col gap-6">
          {perimeters.length > 0 && (
            <div className="break-inside-avoid">
              <h3 className={`${h3} mb-2`}>{f.sections.measurements}</h3>
              <CompareTable rows={perimeters} hasPrevious={Boolean(p)} goal={goal} groupOf={(r) => groupOfSite(r.key)} />
              <p className="mt-2 text-[11.5px] text-[var(--shapeiro-ink-muted)]">{s.sidesNote}</p>
            </div>
          )}
        </section>
      </div>

      <section className="mt-8 break-inside-avoid">
        <h3 className={`${h3} mb-2`}>{f.sections.anamnesis}</h3>
        <p className="text-[13.5px] text-[var(--shapeiro-ink-soft)]" data-testid="sheet-parq">
          {a.anamnesis.parq === null ? s.parqMissing : parqYes.length === 0 ? s.parqAllNo : fillTemplate(s.parqYes, { count: parqYes.length })}
        </p>
        {parqYes.length > 0 && (
          <ol className="mt-1.5 flex list-none flex-col gap-1 text-[13px] text-[var(--shapeiro-ink-soft)]">
            {parqYes.map((i) => <li key={i}><span className="font-semibold">{i + 1}.</span> {copy.parq[i]}</li>)}
          </ol>
        )}
        {filled.length > 0 && (
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2 print:grid-cols-2">
            {filled.map(([k, v]) => (
              <div key={k}><dt className={label}>{k}</dt><dd className="mt-0.5 whitespace-pre-line text-[13.5px] text-[var(--shapeiro-ink)]">{v}</dd></div>
            ))}
          </dl>
        )}
      </section>

      {a.photos.length > 0 && (
        <section className="mt-8 break-inside-avoid">
          <h3 className={`${h3} mb-2`}>{f.sections.photos}</h3>
          <div className="grid grid-cols-3 gap-3">
            {a.photos.map((photo) => (
              <figure key={photo.id} className="flex flex-col gap-1">
                <div className="aspect-[3/4] overflow-hidden rounded-[14px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={assessmentPhotoSrc(photo.url)} alt={copy.pose[photo.pose]} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                </div>
                <figcaption className="text-[11.5px] text-[var(--shapeiro-ink-muted)]">{copy.pose[photo.pose]}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {(a.notes || a.anamnesis.notes) && (
        <section className="mt-8 break-inside-avoid rounded-[14px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-4 py-3 print:bg-transparent">
          <p className={label}>{f.notes}</p>
          <p className="mt-1 whitespace-pre-line text-[13.5px] text-[var(--shapeiro-ink-soft)]">{[a.anamnesis.notes, a.notes].filter(Boolean).join('\n\n')}</p>
        </section>
      )}

      <footer className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 print:grid-cols-2">
        {[s.assessorSignature, s.memberSignature].map((t) => (
          <div key={t} className="flex flex-col gap-1.5">
            <span className="h-8 border-b border-[var(--shapeiro-ink)]" />
            <span className="text-[11px] text-[var(--shapeiro-ink-muted)]">{t}</span>
          </div>
        ))}
      </footer>
    </article>
  );
}
