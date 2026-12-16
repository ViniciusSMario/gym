'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ASSESSMENT_PHOTO_MAX_BYTES, ASSESSMENT_PHOTO_TYPES, ASSESSMENT_SEXES, BODY_FAT_PROTOCOLS, BODY_REGIONS, BODY_SITES, PERMISSIONS,
  PHOTO_POSES, PROTOCOL_SKINFOLDS, REGION_SITES, SITE_REGION, SKINFOLD_SITES, ageOnDate, assessmentConsistency, bodyComposition,
  daysBetween, evolutionTone, vitalSignsAlerts,
} from '@shapeiro/contracts';
import type {
  Assessment, AssessmentSex, BodyFatProtocol, BodyRegion, BodySite, CheckTone, EvolutionMetric, PhotoPose,
  SaveAssessmentInput, WorkoutGoal,
} from '@shapeiro/contracts';
import {
  AlertCircleIcon, BandCard, Button, CheckIcon, ChevronLeftIcon, InnerCard, Input, Select, UploadIcon,
} from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { assessmentPhotoSrc, assessmentsApi } from '../../lib/api-assessments';
import { membersApi } from '../../lib/api-ops';
import { progressApi } from '../../lib/api-progress';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, todayIn } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { Avatar, Delta, num } from '../member/parts';
import { useSession } from '../session-provider';
import { type Activity, type Draft, parse, toDraft, toInput } from './assessment-draft';
import type { MannequinView } from '../mannequin/body-model';
import { DraftMannequin } from '../mannequin/draft-mannequin';


const copy = ptBR.ops.assessments;
const f = copy.form;
const w = copy.wizard;
const STEPS = ['anamnese', 'basicos', 'gordura', 'perimetros', 'conferir', 'fotos'] as const;
type Step = typeof STEPS[number];
const sectionTitle = 'font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]';
const textareaClass = 'w-full rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-2.5 text-[14px] text-[var(--shapeiro-ink)] placeholder:text-[var(--shapeiro-ink-muted)] hover:border-[var(--shapeiro-border-strong)] focus:border-[var(--shapeiro-ink)] focus:bg-[var(--shapeiro-card)] focus:outline-none';
const TONE: Record<CheckTone, string> = {
  critical: 'bg-[var(--shapeiro-accent-bg)] text-[var(--shapeiro-accent)]',
  warning: 'bg-[var(--shapeiro-warning-bg)] text-[var(--shapeiro-warning)]',
  info: 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]',
};

/** Nova avaliação: sem aluno escolhido, mostra a busca; com aluno, o passo a passo. */
export function AssessmentWizardView({ memberId }: { memberId: string | null }) {
  const { user } = useSession();
  if (!hasPermission(user, PERMISSIONS.ASSESSMENTS_WRITE)) return <AdminAccessDenied permission={PERMISSIONS.ASSESSMENTS_WRITE} />;
  return memberId ? <Wizard memberId={memberId} /> : <MemberPicker />;
}

function MemberPicker() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const loader = useCallback((signal?: AbortSignal) => membersApi.list({ q: q.trim() || undefined, pageSize: 12 }, signal), [q]);
  const list = useApiResource(loader, [q], true);
  return (
    <div className="flex flex-col gap-5">
      <h1 className="font-display text-[26px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{w.pickTitle}</h1>
      <BandCard>
        <Input label={w.pickSearch} value={q} onChange={(e) => setQ(e.target.value)} autoFocus data-testid="wizard-pick-search" />
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(list.data?.items ?? []).map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => router.push(`/admin/avaliacoes/nova?aluno=${m.id}`)} data-testid="wizard-pick-member"
                className="flex w-full items-center gap-3 rounded-[14px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-3 py-2.5 text-left hover:bg-[var(--shapeiro-hover)]">
                <Avatar name={m.socialName || m.fullName} size={36} />
                <span className="min-w-0 truncate text-[14px] font-medium text-[var(--shapeiro-ink)]">{m.socialName || m.fullName}</span>
              </button>
            </li>
          ))}
        </ul>
        {list.data && list.data.items.length === 0 && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{w.pickEmpty}</p>}
      </BandCard>
    </div>
  );
}

/** Rascunho com a anamnese, o sexo, a altura e o método copiados da avaliação anterior (o peso e as medidas, nunca). */
function draftFromPrevious(prev: Assessment | null, sex: AssessmentSex): Draft {
  const blank = toDraft(null, prev?.sex ?? sex);
  if (!prev) return { ...blank, protocol: 'POLLOCK_7' };
  const copied = toDraft(prev, prev.sex);
  return { ...blank, height: copied.height, protocol: prev.protocol, parq: copied.parq, activity: copied.activity, smoker: copied.smoker, texts: copied.texts };
}

function Wizard({ memberId }: { memberId: string }) {
  const router = useRouter();
  const { user } = useSession();
  const tz = user?.organization.timezone;
  const memberLoader = useCallback((s?: AbortSignal) => membersApi.detail(memberId, s), [memberId]);
  const member = useApiResource(memberLoader, [memberId], true);
  const listLoader = useCallback((s?: AbortSignal) => assessmentsApi.list(memberId, s), [memberId]);
  const list = useApiResource(listLoader, [memberId], true);
  const canTrain = hasPermission(user, PERMISSIONS.WORKOUTS_READ);
  const progressLoader = useCallback((s?: AbortSignal) => progressApi.get(memberId, 4, s), [memberId]);
  const progress = useApiResource(progressLoader, [memberId], canTrain);

  const [step, setStep] = useState<Step>('anamnese');
  const [visited, setVisited] = useState<Set<Step>>(new Set(['anamnese']));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState<Assessment | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const topRef = useRef<HTMLDivElement>(null);

  const previous = list.data?.items[0] ?? null;
  const m = member.data?.member;
  useEffect(() => {
    if (!draft && m && list.data) setDraft(draftFromPrevious(list.data.items[0] ?? null, m.gender === 'FEMALE' ? 'FEMALE' : 'MALE'));
  }, [draft, m, list.data]);

  // Não perder a avaliação por engano: avisa ao fechar a aba com dados não salvos
  useEffect(() => {
    if (!dirty || saved) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, saved]);

  const age = m?.birthDate && draft ? ageOnDate(m.birthDate, draft.assessedOn) : null;
  const input = useMemo(() => (draft ? toInput(draft) : null), [draft]);
  const composition = useMemo(() => {
    if (!draft || !input || typeof input === 'string') return null;
    return bodyComposition({ sex: draft.sex, age, weightKg: input.weightKg ?? null, heightCm: input.heightCm ?? null, protocol: draft.protocol,
      bodyFatPercentInput: input.bodyFatPercentInput ?? null, skinfolds: input.skinfolds ?? {}, measurements: input.measurements ?? {} });
  }, [draft, input, age]);

  if (member.error || list.error) return <AdminErrorState error={(member.error ?? list.error)!} onRetry={() => { void member.reload(); void list.reload(); }} />;
  if (!member.data || !list.data || !draft || !m) return <AdminLoadingState />;

  const name = m.socialName || m.fullName;
  const goal: WorkoutGoal | null = progress.data?.profile.goal ?? null;
  const fichaHref = `/admin/alunos/${memberId}?aba=corpo`;
  const index = STEPS.indexOf(step);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => { setDirty(true); setDraft((d) => (d ? { ...d, [key]: value } : d)); };
  const go = (next: Step) => {
    setMessage(null);
    setStep(next);
    setVisited((v) => new Set(v).add(next));
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const nextStep = () => {
    if (step === 'basicos') {
      const weight = parse(draft.weight);
      if (weight === null || weight === 'invalid') { setMessage(weight === 'invalid' ? fillTemplate(f.invalidNumber, { field: f.weight }) : w.needWeight); return; }
    }
    if (typeof input === 'string') { setMessage(input); return; }
    go(STEPS[index + 1]!);
  };

  async function save() {
    if (!input || typeof input === 'string') { setMessage(typeof input === 'string' ? input : null); return; }
    setSaving(true); setMessage(null); setErrors({});
    try {
      const created = await assessmentsApi.create({ ...input, memberId });
      setSaved(created);
      setDirty(false);
      go('fotos');
    } catch (error) {
      const feedback = apiErrorFeedback(error);
      setErrors(feedback.fieldErrors); setMessage(feedback.message);
    } finally {
      setSaving(false);
    }
  }

  const sinceDays = previous ? daysBetween(previous.assessedOn, todayIn(tz)) : null;

  return (
    <div className="flex flex-col gap-5" ref={topRef}>
      <Link href={`/admin/alunos/${memberId}`} className="inline-flex w-fit items-center gap-1.5 text-[13px] text-[var(--shapeiro-ink-muted)] hover:text-[var(--shapeiro-ink)]"
        onClick={(e) => { if (dirty && !saved && !window.confirm(w.leaveWarning)) e.preventDefault(); }}>
        <ChevronLeftIcon size={14} /> {fillTemplate(w.backTo, { name })}
      </Link>
      <header className="flex flex-wrap items-center gap-4">
        <Avatar name={name} size={52} />
        <div className="min-w-0">
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]" data-testid="assessment-title">{fillTemplate(w.title, { name })}</h1>
          <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">
            {previous ? fillTemplate(w.previous, { date: brDate(previous.assessedOn), days: sinceDays ?? 0 }) : w.first}
            {age !== null && ` · ${age} anos`}
          </p>
        </div>
      </header>

      <ol className="flex w-full gap-1 overflow-x-auto rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-tray)] p-1" aria-label={fillTemplate(w.stepOf, { n: index + 1, total: STEPS.length })}>
        {STEPS.map((s, i) => {
          const done = saved ? s !== 'fotos' : visited.has(s) && i < index;
          const reachable = saved ? s === 'fotos' : visited.has(s);
          return (
            <li key={s} className="flex-1">
              <button type="button" disabled={!reachable} onClick={() => go(s)} aria-current={step === s ? 'step' : undefined} data-testid={`wizard-step-${s}`}
                className={`flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-medium transition-colors disabled:cursor-default ${step === s
                  ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : reachable ? 'text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]' : 'text-[var(--shapeiro-ink-muted)] opacity-60'}`}>
                {done ? <CheckIcon size={13} /> : <span className="tabular-nums">{i + 1}</span>}
                {w.steps[s]}
              </button>
            </li>
          );
        })}
      </ol>

      <BandCard>
        {message && <FormAlert message={message} />}
        {step === 'anamnese' && <AnamnesisStep draft={draft} set={set} previous={previous} />}
        {step === 'basicos' && <BasicsStep draft={draft} set={set} previous={previous} errors={errors} bmi={composition?.bmi ?? null} />}
        {step === 'gordura' && <FatStep draft={draft} set={set} previous={previous} age={age} composition={composition} goal={goal} />}
        {step === 'perimetros' && <MeasuresStep draft={draft} set={set} previous={previous} goal={goal} />}
        {step === 'conferir' && input && typeof input !== 'string' && (
          <ReviewStep draft={draft} set={set} input={input} previous={previous} composition={composition} goal={goal} />
        )}
        {step === 'fotos' && saved && <PhotosStep assessment={saved} previous={previous} onChange={setSaved} onError={setMessage} />}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--shapeiro-border)] pt-4">
          {step !== 'fotos' ? (
            <Button variant="ghost" onClick={() => go(STEPS[index - 1]!)} disabled={index === 0}>{w.back}</Button>
          ) : <span />}
          {step === 'conferir' && <Button variant="primary" loading={saving} onClick={() => void save()} data-testid="assessment-save">{saving ? w.saving : w.save}</Button>}
          {index < STEPS.indexOf('conferir') && <Button variant="primary" onClick={nextStep} data-testid="wizard-next">{w.next}</Button>}
          {step === 'fotos' && (
            <Button variant="primary" onClick={() => router.push(fichaHref)} data-testid="wizard-finish">
              {saved && saved.photos.length > 0 ? w.finish : w.skipPhotos}
            </Button>
          )}
        </div>
      </BandCard>
    </div>
  );
}

type SetDraft = <K extends keyof Draft>(key: K, value: Draft[K]) => void;

function Before({ value }: { value: string | null }) {
  if (!value) return null;
  return <span className="text-[11px] tabular-nums text-[var(--shapeiro-ink-muted)]">{fillTemplate(w.before, { value })}</span>;
}

function AnamnesisStep({ draft, set, previous }: { draft: Draft; set: SetDraft; previous: Assessment | null }) {
  const vitals = vitalSignsAlerts({ systolic: null, diastolic: null, restingHeartRate: null, parq: draft.parq });
  return (
    <InnerCard className="flex flex-col gap-4" data-testid="wizard-anamnese">
      <h2 className={sectionTitle}>{f.sections.anamnesis}</h2>
      {previous && <p className="rounded-[12px] bg-[var(--shapeiro-field)] px-3 py-2 text-[13px] text-[var(--shapeiro-ink-soft)]">{fillTemplate(w.copiedAnamnesis, { date: brDate(previous.assessedOn) })}</p>}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{f.parqTitle}</legend>
        {copy.parq.map((question, i) => (
          <div key={i} className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--shapeiro-border)] pb-2 text-[13px] last:border-0">
            <span className="min-w-0 flex-1 text-[var(--shapeiro-ink)]">{i + 1}. {question}</span>
            <div role="radiogroup" aria-label={`${i + 1}. ${question}`} className="flex gap-1">
              {([true, false] as const).map((answer) => (
                <button key={String(answer)} type="button" role="radio" aria-checked={draft.parq[i] === answer}
                  onClick={() => set('parq', draft.parq.map((v, k) => (k === i ? answer : v)))}
                  className={`h-8 rounded-full px-3 text-[12px] font-medium transition-colors ${draft.parq[i] === answer
                    ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'border border-[var(--shapeiro-border)] text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
                  {answer ? f.yes : f.no}
                </button>
              ))}
            </div>
          </div>
        ))}
      </fieldset>
      {vitals.map((a) => <AlertLine key={a.code} tone={a.tone} text={w.vital[a.code]} testId={`vital-${a.code}`} />)}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {(['goals', 'injuries', 'diseases', 'medications', 'surgeries'] as const).map((key) => (
          <label key={key} className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{f[key]}</span>
            <textarea rows={2} maxLength={key === 'goals' ? 500 : 1000} value={draft.texts[key]} className={textareaClass}
              onChange={(e) => set('texts', { ...draft.texts, [key]: e.target.value })} />
          </label>
        ))}
        <div className="grid grid-cols-2 gap-3">
          <Select label={f.activityLevel} value={draft.activity} onChange={(e) => set('activity', e.target.value as Activity | '')}>
            <option value="">{f.activityNone}</option>
            {(Object.keys(copy.activity) as Activity[]).map((a) => <option key={a} value={a}>{copy.activity[a]}</option>)}
          </Select>
          <Select label={f.smoker} value={draft.smoker} onChange={(e) => set('smoker', e.target.value as Draft['smoker'])}>
            <option value="">{f.activityNone}</option>
            <option value="yes">{f.yes}</option>
            <option value="no">{f.no}</option>
          </Select>
        </div>
      </div>
    </InnerCard>
  );
}

function BasicsStep({ draft, set, previous, errors, bmi }: { draft: Draft; set: SetDraft; previous: Assessment | null; errors: FieldErrors; bmi: number | null }) {
  const n = (v: string) => { const p = parse(v); return typeof p === 'number' ? p : null; };
  const vitals = vitalSignsAlerts({ systolic: n(draft.systolic), diastolic: n(draft.diastolic), restingHeartRate: n(draft.heartRate), parq: null });
  const field = (label: string, key: 'weight' | 'height' | 'heartRate' | 'systolic' | 'diastolic', prev: number | null | undefined, unit: string, testId?: string, error?: string) => (
    <div className="flex flex-col gap-1">
      <Input label={label} inputMode="decimal" value={draft[key]} error={error} onChange={(e) => set(key, e.target.value)} data-testid={testId} />
      <Before value={prev !== null && prev !== undefined ? `${num(prev)}${unit}` : null} />
    </div>
  );
  return (
    <InnerCard className="flex flex-col gap-4" data-testid="wizard-basicos">
      <h2 className={sectionTitle}>{w.steps.basicos}</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Input label={f.assessedOn} type="date" value={draft.assessedOn} max={todayIn()} error={errors.assessedOn} onChange={(e) => set('assessedOn', e.target.value)} />
        <Select label={f.sex} hint={f.sexHint} value={draft.sex} onChange={(e) => set('sex', e.target.value as AssessmentSex)}>
          {ASSESSMENT_SEXES.map((s) => <option key={s} value={s}>{copy.sex[s]}</option>)}
        </Select>
        {field(f.weight, 'weight', previous?.weightKg, ' kg', 'assessment-weight', errors.weightKg)}
        {field(f.height, 'height', previous?.heightCm, ' cm', 'assessment-height', errors.heightCm)}
        {field(f.heartRate, 'heartRate', previous?.restingHeartRate, ' bpm', undefined, errors.restingHeartRate)}
        {field(f.systolic, 'systolic', previous?.systolic, '', undefined, errors.systolic)}
        {field(f.diastolic, 'diastolic', previous?.diastolic, '', undefined, errors.diastolic)}
        <div className="flex items-end">
          {bmi !== null && <span className="rounded-full bg-[var(--shapeiro-field)] px-3 py-1.5 text-[13px] font-medium tabular-nums text-[var(--shapeiro-ink)]" data-testid="wizard-bmi">{fillTemplate(w.bmiLive, { value: num(bmi) })}</span>}
        </div>
      </div>
      {vitals.map((a) => <AlertLine key={a.code} tone={a.tone} text={w.vital[a.code]} testId={`vital-${a.code}`} />)}
    </InnerCard>
  );
}

type Composition = ReturnType<typeof bodyComposition> | null;

function FatStep({ draft, set, previous, age, composition, goal }: {
  draft: Draft; set: SetDraft; previous: Assessment | null; age: number | null; composition: Composition; goal: WorkoutGoal | null;
}) {
  const folds = draft.protocol === 'POLLOCK_3' || draft.protocol === 'POLLOCK_7' ? PROTOCOL_SKINFOLDS[draft.protocol][draft.sex] : [];
  const sameProtocol = !previous || previous.protocol === draft.protocol;
  return (
    <InnerCard className="flex flex-col gap-4" data-testid="wizard-gordura">
      <h2 className={sectionTitle}>{w.steps.gordura}</h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <Select label={f.protocol} value={draft.protocol} onChange={(e) => set('protocol', e.target.value as BodyFatProtocol)} data-testid="assessment-protocol">
            {BODY_FAT_PROTOCOLS.map((p) => <option key={p} value={p}>{copy.protocol[p]}</option>)}
          </Select>
          {previous && !sameProtocol && previous.protocol !== 'NONE' && <AlertLine tone="info" text={fillTemplate(w.sameProtocol, { protocol: copy.protocol[previous.protocol] })} />}
          {draft.protocol === 'NONE' && <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{w.noProtocolHint}</p>}
          {draft.protocol === 'BIOIMPEDANCE' && (
            <div className="flex flex-col gap-1">
              <Input label={f.bodyFat} inputMode="decimal" value={draft.bodyFat} onChange={(e) => set('bodyFat', e.target.value)} />
              <Before value={previous?.bodyFatPercentInput != null ? `${num(previous.bodyFatPercentInput)}%` : null} />
            </div>
          )}
          {folds.length > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{f.skinfoldsTitle}</legend>
              <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{w.foldsHint}</p>
              {age === null && <p className="text-[12px] text-[var(--shapeiro-accent)]">{f.needsAge}</p>}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {SKINFOLD_SITES.filter((s) => folds.includes(s)).map((site) => (
                  <div key={site} className="flex flex-col gap-1">
                    <Input label={copy.skinfold[site]} inputMode="decimal" value={draft.skinfolds[site] ?? ''}
                      onChange={(e) => set('skinfolds', { ...draft.skinfolds, [site]: e.target.value })} data-testid={`skinfold-${site}`} />
                    <Before value={previous?.skinfolds[site] !== undefined && sameProtocol ? `${num(previous.skinfolds[site]!)} mm` : null} />
                  </div>
                ))}
              </div>
            </fieldset>
          )}
        </div>
        <ResultCard composition={composition} previous={sameProtocol ? previous : null} goal={goal} />
      </div>
    </InnerCard>
  );
}

function ResultCard({ composition, previous, goal }: { composition: Composition; previous: Assessment | null; goal: WorkoutGoal | null }) {
  const rows: Array<[string, number | null | undefined, number | null | undefined, string, EvolutionMetric, number]> = [
    [copy.stats.bodyFat, composition?.bodyFatPercent, previous?.composition.bodyFatPercent, '%', 'bodyFat', 1],
    [copy.stats.leanMass, composition?.leanMassKg, previous?.composition.leanMassKg, ' kg', 'leanMass', 1],
    [copy.stats.fatMass, composition?.fatMassKg, previous?.composition.fatMassKg, ' kg', 'fatMass', 1],
    [copy.stats.bmi, composition?.bmi, previous?.composition.bmi, '', 'bmi', 1],
    [copy.stats.whr, composition?.waistHipRatio, previous?.composition.waistHipRatio, '', 'waistHip', 2],
  ];
  return (
    <div className="rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-3.5" data-testid="assessment-preview">
      <p className="mb-2 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{f.resultTitle}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
        {rows.map(([label, value, before, unit, metric, digits]) => (
          <div key={label}>
            <dt className="text-[12px] text-[var(--shapeiro-ink-muted)]">{label}</dt>
            <dd className="font-semibold tabular-nums text-[var(--shapeiro-ink)]">{value === null || value === undefined ? '—' : `${value.toLocaleString('pt-BR')}${unit}`}</dd>
            {value != null && before != null && (
              <dd className="text-[12px]"><Delta value={value - before} unit={unit === '%' ? 'p.p.' : unit.trim()} digits={digits} tone={evolutionTone(metric, value - before, goal)} /></dd>
            )}
          </div>
        ))}
      </dl>
    </div>
  );
}

const MEASURE_ORDER: BodyRegion[] = [...BODY_REGIONS];

function MeasuresStep({ draft, set, previous, goal }: { draft: Draft; set: SetDraft; previous: Assessment | null; goal: WorkoutGoal | null }) {
  const [selected, setSelected] = useState<BodyRegion | null>(null);
  const [view, setView] = useState<MannequinView>('front');
  const [noWebgl, setNoWebgl] = useState(false);
  const onUnavailable = useCallback(() => setNoWebgl(true), []);
  const refs = useRef<Partial<Record<BodySite, HTMLInputElement | null>>>({});
  const done = BODY_SITES.filter((s) => (draft.measurements[s] ?? '').trim() !== '').length;

  const pick = (region: BodyRegion) => {
    setSelected(region);
    const first = REGION_SITES[region][0];
    const el = first ? refs.current[first] : null;
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.focus({ preventScroll: true });
  };

  return (
    <InnerCard className="flex flex-col gap-4" data-testid="wizard-perimetros">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className={sectionTitle}>{f.sections.measurements}</h2>
          <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{f.measurementsHint} {w.tapRegion}</p>
        </div>
        <span className="rounded-full bg-[var(--shapeiro-field)] px-3 py-1 text-[12px] font-medium tabular-nums text-[var(--shapeiro-ink-soft)]" data-testid="wizard-measures-count">
          {fillTemplate(w.measuresCount, { done, total: BODY_SITES.length })}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div className="flex flex-col gap-2 lg:sticky lg:top-4 lg:self-start">
          <div role="group" aria-label={copy.dragHint} className="flex w-fit gap-1 rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] p-1">
            {(['front', 'side', 'back'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
                className={`h-7 rounded-full px-3 text-[12px] font-medium ${view === v ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
                {copy.view[v]}
              </button>
            ))}
          </div>
          <div className="relative min-h-[460px] sm:min-h-[540px]">
            {noWebgl ? <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noWebgl}</p>
              : <DraftMannequin sex={draft.sex} height={draft.height} weight={draft.weight} measurements={draft.measurements} selected={selected} view={view}
                regionLabel={(r) => copy.region[r]} onSelect={pick} onUnavailable={onUnavailable} />}
          </div>
          <p className="text-[11px] text-[var(--shapeiro-ink-muted)]">{copy.sideNote}</p>
        </div>
        <div className="flex flex-col gap-2">
          {MEASURE_ORDER.map((region) => (
            <fieldset key={region} onFocus={() => setSelected(region)}
              className={`flex flex-col gap-2 rounded-[14px] border px-3 py-2.5 transition-colors ${selected === region ? 'border-[var(--shapeiro-ink)] bg-[var(--shapeiro-card)]' : 'border-[var(--shapeiro-border)]'}`}>
              <legend className="sr-only">{copy.region[region]}</legend>
              {REGION_SITES[region].length > 1 && <span className="text-[13px] font-medium text-[var(--shapeiro-ink)]">{copy.region[region]}</span>}
              <div className="grid grid-cols-2 gap-2.5">
                {REGION_SITES[region].map((site) => {
                  const now = parse(draft.measurements[site]);
                  const before = previous?.measurements[site];
                  return (
                    <div key={site} className="flex flex-col gap-1">
                      <Input ref={(el: HTMLInputElement | null) => { refs.current[site] = el; }} label={copy.site[site]} inputMode="decimal" value={draft.measurements[site] ?? ''}
                        onChange={(e) => set('measurements', { ...draft.measurements, [site]: e.target.value })} data-testid={`measure-${site}`} />
                      <span className="flex items-center justify-between gap-2 text-[11px]">
                        <Before value={before !== undefined ? `${num(before)} cm` : null} />
                        {typeof now === 'number' && before !== undefined && <Delta value={now - before} unit="cm" tone={evolutionTone(site, now - before, goal)} />}
                      </span>
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
      </div>
    </InnerCard>
  );
}

function ReviewStep({ draft, set, input, previous, composition, goal }: {
  draft: Draft; set: SetDraft; input: SaveAssessmentInput; previous: Assessment | null; composition: Composition; goal: WorkoutGoal | null;
}) {
  const vitals = vitalSignsAlerts({ systolic: input.systolic ?? null, diastolic: input.diastolic ?? null, restingHeartRate: input.restingHeartRate ?? null, parq: draft.parq });
  const consistency = assessmentConsistency(
    { assessedOn: input.assessedOn, weightKg: input.weightKg ?? null, heightCm: input.heightCm ?? null, protocol: input.protocol ?? 'NONE',
      bodyFatPercent: composition?.bodyFatPercent ?? null, measurements: input.measurements ?? {} },
    previous ? { assessedOn: previous.assessedOn, weightKg: previous.weightKg, heightCm: previous.heightCm, protocol: previous.protocol,
      bodyFatPercent: previous.composition.bodyFatPercent, measurements: previous.measurements } : null,
  );
  const siteName = (site?: BodySite) => (site ? (site.endsWith('_RIGHT') ? copy.region[SITE_REGION[site]].replace(/ direit[oa]$/, '') : copy.site[site]) : '');
  const changes = previous ? (Object.entries(input.measurements ?? {}) as Array<[BodySite, number]>)
    .filter(([site]) => previous.measurements[site] !== undefined)
    .map(([site, v]) => ({ site, delta: v - previous.measurements[site]! }))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 6) : [];

  return (
    <div className="flex flex-col gap-4" data-testid="wizard-conferir">
      <InnerCard className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className={sectionTitle}>{w.resultTitle}</h2>
          {previous && <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{fillTemplate(w.vsPrevious, { date: brDate(previous.assessedOn) })}</span>}
        </div>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <Tile label={copy.stats.weight} value={input.weightKg ?? null} before={previous?.weightKg ?? null} unit="kg" metric="weight" goal={goal} testId="review-weight" />
          <Tile label={copy.stats.bodyFat} value={composition?.bodyFatPercent ?? null} before={previous && previous.protocol === input.protocol ? previous.composition.bodyFatPercent : null} unit="%" deltaUnit="p.p." metric="bodyFat" goal={goal} testId="review-bodyfat" />
          <Tile label={copy.stats.leanMass} value={composition?.leanMassKg ?? null} before={previous && previous.protocol === input.protocol ? previous.composition.leanMassKg : null} unit="kg" metric="leanMass" goal={goal} />
          <Tile label={copy.stats.fatMass} value={composition?.fatMassKg ?? null} before={previous && previous.protocol === input.protocol ? previous.composition.fatMassKg : null} unit="kg" metric="fatMass" goal={goal} />
        </div>
        {changes.length > 0 && (
          <ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
            {changes.map(({ site, delta }) => (
              <li key={site} className="flex items-center justify-between gap-2 border-b border-[var(--shapeiro-border)] py-1.5 text-[13px]">
                <span className="text-[var(--shapeiro-ink)]">{copy.site[site]}</span>
                <Delta value={delta} unit="cm" tone={evolutionTone(site, delta, goal)} />
              </li>
            ))}
          </ul>
        )}
      </InnerCard>

      <InnerCard className="flex flex-col gap-2" data-testid="wizard-checks">
        <h2 className={sectionTitle}>{w.checksTitle}</h2>
        {vitals.length + consistency.length === 0 ? (
          <p className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--shapeiro-positive)]"><CheckIcon size={14} /> {w.checksNone}</p>
        ) : (
          <>
            {vitals.map((a) => <AlertLine key={a.code} tone={a.tone} text={w.vital[a.code]} testId={`vital-${a.code}`} />)}
            {consistency.map((a, i) => (
              <AlertLine key={`${a.code}-${a.site ?? i}`} tone={a.tone} testId={`check-${a.code}`}
                text={fillTemplate(w.consistency[a.code], { value: a.value !== undefined ? `${a.value > 0 ? '+' : ''}${num(a.value)}` : '', days: a.days ?? 0, site: siteName(a.site) })} />
            ))}
          </>
        )}
      </InnerCard>

      <InnerCard className="flex flex-col gap-2">
        <label className="flex flex-col gap-1.5">
          <span className={sectionTitle}>{w.notesLabel}</span>
          <textarea rows={3} maxLength={2000} value={draft.notes} className={textareaClass} placeholder={w.notesPlaceholder} onChange={(e) => set('notes', e.target.value)} />
        </label>
      </InnerCard>
    </div>
  );
}

function Tile({ label, value, before, unit, deltaUnit, metric, goal, testId }: {
  label: string; value: number | null; before: number | null; unit: string; deltaUnit?: string; metric: EvolutionMetric; goal: WorkoutGoal | null; testId?: string;
}) {
  return (
    <div className="flex flex-col gap-0.5 rounded-[12px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-3 py-2.5" data-testid={testId}>
      <span className="text-[12px] text-[var(--shapeiro-ink-muted)]">{label}</span>
      <span className="text-[20px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{value === null ? '—' : `${num(value)}${unit === '%' ? '%' : ` ${unit}`}`}</span>
      {value !== null && before !== null && <Delta value={value - before} unit={deltaUnit ?? unit} tone={evolutionTone(metric, value - before, goal)} pill />}
    </div>
  );
}

function PhotosStep({ assessment, previous, onChange, onError }: {
  assessment: Assessment; previous: Assessment | null; onChange: (a: Assessment) => void; onError: (msg: string | null) => void;
}) {
  const [uploading, setUploading] = useState<PhotoPose | null>(null);
  const inputs = useRef<Partial<Record<PhotoPose, HTMLInputElement | null>>>({});
  async function upload(pose: PhotoPose, file: File | undefined) {
    if (!file) return;
    onError(null);
    if (!(ASSESSMENT_PHOTO_TYPES as readonly string[]).includes(file.type) || file.size > ASSESSMENT_PHOTO_MAX_BYTES) { onError(f.photosHint); return; }
    setUploading(pose);
    try { onChange(await assessmentsApi.addPhoto(assessment.id, pose, file)); } catch (error) { onError(apiErrorFeedback(error).message); } finally { setUploading(null); }
  }
  return (
    <InnerCard className="flex flex-col gap-4" data-testid="wizard-fotos">
      <p className="inline-flex items-center gap-2 text-[14px] font-medium text-[var(--shapeiro-positive)]" data-testid="wizard-saved"><CheckIcon size={15} /> {w.savedTitle}</p>
      <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{w.photosIntro}</p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {PHOTO_POSES.map((pose) => {
          const now = assessment.photos.find((p) => p.pose === pose);
          const before = previous?.photos.find((p) => p.pose === pose);
          return (
            <div key={pose} className="flex flex-col gap-2" data-testid={`photo-${pose}`}>
              <span className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{copy.pose[pose]}</span>
              <div className={`grid gap-1.5 ${before ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {before && <PhotoBox url={before.url} caption={w.previousPhoto} />}
                <PhotoBox url={now?.url} caption={brDate(assessment.assessedOn)} />
              </div>
              <input ref={(el) => { inputs.current[pose] = el; }} type="file" accept={ASSESSMENT_PHOTO_TYPES.join(',')} className="sr-only"
                aria-label={`${f.upload} — ${copy.pose[pose]}`} data-testid={`photo-input-${pose}`}
                onChange={(e) => { void upload(pose, e.target.files?.[0]); e.target.value = ''; }} />
              <Button variant="secondary" size="sm" loading={uploading === pose} leftIcon={<UploadIcon size={14} />} onClick={() => inputs.current[pose]?.click()}>
                {uploading === pose ? f.uploading : now ? f.replace : f.upload}
              </Button>
            </div>
          );
        })}
      </div>
    </InnerCard>
  );
}

function PhotoBox({ url, caption }: { url?: string; caption: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-[10px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url ? <img src={assessmentPhotoSrc(url)} alt={caption} className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : <UploadIcon size={20} className="text-[var(--shapeiro-ink-muted)]" />}
      </div>
      <span className="text-center text-[11px] tabular-nums text-[var(--shapeiro-ink-muted)]">{caption}</span>
    </div>
  );
}

function AlertLine({ tone, text, testId }: { tone: CheckTone; text: string; testId?: string }) {
  return (
    <p className={`flex items-start gap-2 rounded-[12px] px-3 py-2 text-[13px] font-medium ${TONE[tone]}`} role="status" data-testid={testId}>
      <AlertCircleIcon size={15} className="mt-0.5 shrink-0" /> {text}
    </p>
  );
}

