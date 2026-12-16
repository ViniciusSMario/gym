/**
 * Conferências da avaliação física, mostradas ao professor antes de salvar:
 * sinais vitais fora da faixa, PAR-Q com "sim" e números que mudaram demais desde a última
 * avaliação (quase sempre erro de digitação ou de fita). Nada aqui bloqueia o salvamento:
 * o professor confere e decide.
 */
import type { BodyFatProtocol, BodySite } from './assessments';
import { daysBetween } from './finance';

export type CheckTone = 'critical' | 'warning' | 'info';

export type VitalCode = 'PARQ_YES' | 'BP_HIGH' | 'BP_ELEVATED' | 'BP_LOW' | 'HR_HIGH' | 'HR_LOW';
export interface VitalAlert { code: VitalCode; tone: CheckTone }

/** Faixas usuais para adulto em repouso (Diretriz Brasileira de Hipertensão 2020; FC 50–100 bpm). */
export function vitalSignsAlerts(input: {
  systolic: number | null; diastolic: number | null; restingHeartRate: number | null; parq: Array<boolean | null> | null;
}): VitalAlert[] {
  const out: VitalAlert[] = [];
  if (input.parq?.some((answer) => answer === true)) out.push({ code: 'PARQ_YES', tone: 'critical' });
  const { systolic: s, diastolic: d } = input;
  if (s !== null || d !== null) {
    if ((s ?? 0) >= 140 || (d ?? 0) >= 90) out.push({ code: 'BP_HIGH', tone: 'critical' });
    else if ((s ?? 0) >= 130 || (d ?? 0) >= 85) out.push({ code: 'BP_ELEVATED', tone: 'warning' });
    else if ((s !== null && s < 90) || (d !== null && d < 60)) out.push({ code: 'BP_LOW', tone: 'warning' });
  }
  const hr = input.restingHeartRate;
  if (hr !== null && hr > 100) out.push({ code: 'HR_HIGH', tone: 'warning' });
  if (hr !== null && hr < 50) out.push({ code: 'HR_LOW', tone: 'info' });
  return out;
}

export type ConsistencyCode = 'WEIGHT_JUMP' | 'HEIGHT_CHANGED' | 'BODY_FAT_JUMP' | 'MEASURE_JUMP' | 'SIDE_GAP' | 'PROTOCOL_CHANGED';
export interface ConsistencyAlert { code: ConsistencyCode; tone: CheckTone; site?: BodySite; value?: number; days?: number }

export interface AssessmentSnapshot {
  assessedOn: string;
  weightKg: number | null;
  heightCm: number | null;
  protocol: BodyFatProtocol;
  bodyFatPercent: number | null;
  measurements: Partial<Record<BodySite, number>>;
}

const SIDED: Array<[BodySite, BodySite]> = [
  ['ARM_RELAXED_RIGHT', 'ARM_RELAXED_LEFT'], ['ARM_FLEXED_RIGHT', 'ARM_FLEXED_LEFT'], ['FOREARM_RIGHT', 'FOREARM_LEFT'],
  ['THIGH_RIGHT', 'THIGH_LEFT'], ['CALF_RIGHT', 'CALF_LEFT'],
];
const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Compara com a avaliação anterior. Limites pensados para pegar erro, não variação normal:
 * - peso: mais de 1 kg por semana desde a anterior (mínimo 3 kg);
 * - % de gordura: mais de 1 p.p. por semana (mínimo 3 p.p.), só se o protocolo for o mesmo;
 * - perímetro: mais de 8% e mais de 3 cm;
 * - altura de adulto: mais de 2 cm;
 * - direito × esquerdo na mesma avaliação: mais de 10% e mais de 2 cm.
 */
export function assessmentConsistency(current: AssessmentSnapshot, previous: AssessmentSnapshot | null): ConsistencyAlert[] {
  const out: ConsistencyAlert[] = [];
  for (const [right, left] of SIDED) {
    const r = current.measurements[right]; const l = current.measurements[left];
    if (r !== undefined && l !== undefined && Math.abs(r - l) > 2 && Math.abs(r - l) / Math.max(r, l) > 0.1) {
      out.push({ code: 'SIDE_GAP', tone: 'warning', site: right, value: round1(Math.abs(r - l)) });
    }
  }
  if (!previous) return out;
  const weeks = Math.max(daysBetween(previous.assessedOn, current.assessedOn), 1) / 7;
  const days = daysBetween(previous.assessedOn, current.assessedOn);

  if (current.weightKg !== null && previous.weightKg !== null) {
    const delta = current.weightKg - previous.weightKg;
    if (Math.abs(delta) > Math.max(3, weeks)) out.push({ code: 'WEIGHT_JUMP', tone: 'warning', value: round1(delta), days });
  }
  if (current.heightCm !== null && previous.heightCm !== null && Math.abs(current.heightCm - previous.heightCm) > 2) {
    out.push({ code: 'HEIGHT_CHANGED', tone: 'warning', value: round1(current.heightCm - previous.heightCm) });
  }
  if (current.protocol !== previous.protocol && current.protocol !== 'NONE' && previous.protocol !== 'NONE') {
    out.push({ code: 'PROTOCOL_CHANGED', tone: 'info' });
  } else if (current.bodyFatPercent !== null && previous.bodyFatPercent !== null) {
    const delta = current.bodyFatPercent - previous.bodyFatPercent;
    if (Math.abs(delta) > Math.max(3, weeks)) out.push({ code: 'BODY_FAT_JUMP', tone: 'warning', value: round1(delta), days });
  }
  for (const [site, now] of Object.entries(current.measurements) as Array<[BodySite, number]>) {
    const before = previous.measurements[site];
    if (before === undefined) continue;
    const delta = now - before;
    if (Math.abs(delta) > 3 && Math.abs(delta) / before > 0.08) out.push({ code: 'MEASURE_JUMP', tone: 'warning', site, value: round1(delta) });
  }
  return out;
}
