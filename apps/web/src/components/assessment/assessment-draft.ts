import { PARQ_QUESTIONS, PROTOCOL_SKINFOLDS } from '@shapeiro/contracts';
import type { Assessment, AssessmentSex, BodyFatProtocol, BodySite, SaveAssessmentInput, SkinfoldSite } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { todayIn } from '../../lib/ops-format';

/** Rascunho da avaliação em texto (como o professor digita) e a conversão para o que a API recebe. */
const copy = ptBR.ops.assessments;
const f = copy.form;
export type Activity = keyof typeof copy.activity;
export type TextKey = 'goals' | 'injuries' | 'diseases' | 'medications' | 'surgeries' | 'notes';

export type Draft = {
  assessedOn: string; sex: AssessmentSex; weight: string; height: string; heartRate: string; systolic: string; diastolic: string;
  protocol: BodyFatProtocol; bodyFat: string; skinfolds: Partial<Record<SkinfoldSite, string>>; measurements: Partial<Record<BodySite, string>>;
  parq: Array<boolean | null>; activity: Activity | ''; smoker: '' | 'yes' | 'no'; texts: Record<TextKey, string>; notes: string;
};

const text = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
const mapText = <K extends string>(map: Partial<Record<K, number>>) =>
  Object.fromEntries(Object.entries(map).map(([k, v]) => [k, text(v as number)])) as Partial<Record<K, string>>;

export function toDraft(a: Assessment | null, sex: AssessmentSex): Draft {
  return {
    assessedOn: a?.assessedOn ?? todayIn(), sex: a?.sex ?? sex, weight: text(a?.weightKg), height: text(a?.heightCm),
    heartRate: text(a?.restingHeartRate), systolic: text(a?.systolic), diastolic: text(a?.diastolic), protocol: a?.protocol ?? 'NONE',
    bodyFat: text(a?.bodyFatPercentInput), skinfolds: mapText(a?.skinfolds ?? {}), measurements: mapText(a?.measurements ?? {}),
    parq: a?.anamnesis.parq ?? Array.from({ length: PARQ_QUESTIONS }, () => null),
    activity: a?.anamnesis.activityLevel ?? '', smoker: a?.anamnesis.smoker === null || !a ? '' : a.anamnesis.smoker ? 'yes' : 'no',
    texts: {
      goals: a?.anamnesis.goals ?? '', injuries: a?.anamnesis.injuries ?? '', diseases: a?.anamnesis.diseases ?? '',
      medications: a?.anamnesis.medications ?? '', surgeries: a?.anamnesis.surgeries ?? '', notes: a?.anamnesis.notes ?? '',
    },
    notes: a?.notes ?? '',
  };
}

/** Texto do campo → número (vírgula ou ponto) ou null; 'invalid' se não for número. */
export const parse = (value: string | undefined): number | null | 'invalid' => {
  const clean = (value ?? '').trim().replace(',', '.');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : 'invalid';
};

export function toInput(d: Draft): SaveAssessmentInput | string {
  // PAR-Q pela metade não vale como questionário e sumiria ao salvar (inclusive um "sim"): ou as 7, ou nenhuma.
  const answered = d.parq.filter((v) => v !== null).length;
  if (answered > 0 && answered < d.parq.length) return fillTemplate(f.parqIncomplete, { missing: d.parq.length - answered });
  const nums: Record<string, number | null> = {};
  const fields: Array<[string, string, string]> = [
    ['weightKg', d.weight, f.weight], ['heightCm', d.height, f.height], ['restingHeartRate', d.heartRate, f.heartRate],
    ['systolic', d.systolic, f.systolic], ['diastolic', d.diastolic, f.diastolic], ['bodyFatPercentInput', d.protocol === 'BIOIMPEDANCE' ? d.bodyFat : '', f.bodyFat],
  ];
  for (const [key, value, label] of fields) {
    const n = parse(value);
    if (n === 'invalid') return fillTemplate(f.invalidNumber, { field: label });
    nums[key] = n;
  }
  const collect = <K extends string>(map: Partial<Record<K, string>>, labels: Record<K, string>, allowed?: readonly K[]) => {
    const out: Partial<Record<K, number>> = {};
    for (const [key, value] of Object.entries(map) as Array<[K, string]>) {
      if (allowed && !allowed.includes(key)) continue;
      const n = parse(value);
      if (n === 'invalid') return fillTemplate(f.invalidNumber, { field: labels[key] });
      if (n !== null) out[key] = n;
    }
    return out;
  };
  const allowedFolds = d.protocol === 'POLLOCK_3' || d.protocol === 'POLLOCK_7' ? PROTOCOL_SKINFOLDS[d.protocol][d.sex] : [];
  const skinfolds = collect(d.skinfolds, copy.skinfold, allowedFolds);
  if (typeof skinfolds === 'string') return skinfolds;
  const measurements = collect(d.measurements, copy.site);
  if (typeof measurements === 'string') return measurements;
  const integer = (v: number | null) => (v === null ? null : Math.round(v));
  return {
    assessedOn: d.assessedOn, sex: d.sex, weightKg: nums.weightKg ?? null, heightCm: nums.heightCm ?? null,
    restingHeartRate: integer(nums.restingHeartRate ?? null), systolic: integer(nums.systolic ?? null), diastolic: integer(nums.diastolic ?? null),
    protocol: d.protocol, bodyFatPercentInput: nums.bodyFatPercentInput ?? null, skinfolds, measurements,
    anamnesis: {
      parq: d.parq.every((v) => v !== null) ? (d.parq as boolean[]) : null,
      activityLevel: d.activity || null, smoker: d.smoker === '' ? null : d.smoker === 'yes',
      goals: d.texts.goals || null, injuries: d.texts.injuries || null, diseases: d.texts.diseases || null,
      medications: d.texts.medications || null, surgeries: d.texts.surgeries || null, notes: d.texts.notes || null,
    },
    notes: d.notes || null,
  };
}

