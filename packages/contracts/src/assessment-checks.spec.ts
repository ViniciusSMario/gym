import { describe, expect, it } from 'vitest';
import { assessmentConsistency, vitalSignsAlerts, type AssessmentSnapshot } from './assessment-checks';

const codes = (list: Array<{ code: string }>) => list.map((a) => a.code);
const vitals = { systolic: null, diastolic: null, restingHeartRate: null, parq: null };

describe('sinais vitais e PAR-Q', () => {
  it('normal não avisa', () => {
    expect(vitalSignsAlerts({ systolic: 120, diastolic: 80, restingHeartRate: 68, parq: [false, false, false] })).toEqual([]);
  });
  it('qualquer "sim" no PAR-Q pede liberação médica', () => {
    expect(vitalSignsAlerts({ ...vitals, parq: [false, true, null] })).toEqual([{ code: 'PARQ_YES', tone: 'critical' }]);
  });
  it('pressão: alta (≥140/90), limítrofe (≥130/85) e baixa (<90/60)', () => {
    expect(codes(vitalSignsAlerts({ ...vitals, systolic: 142, diastolic: 80 }))).toEqual(['BP_HIGH']);
    expect(codes(vitalSignsAlerts({ ...vitals, systolic: 125, diastolic: 92 }))).toEqual(['BP_HIGH']);
    expect(codes(vitalSignsAlerts({ ...vitals, systolic: 132, diastolic: 80 }))).toEqual(['BP_ELEVATED']);
    expect(codes(vitalSignsAlerts({ ...vitals, systolic: 85, diastolic: 55 }))).toEqual(['BP_LOW']);
  });
  it('frequência de repouso', () => {
    expect(codes(vitalSignsAlerts({ ...vitals, restingHeartRate: 108 }))).toEqual(['HR_HIGH']);
    expect(vitalSignsAlerts({ ...vitals, restingHeartRate: 46 })).toEqual([{ code: 'HR_LOW', tone: 'info' }]);
  });
});

const before: AssessmentSnapshot = {
  assessedOn: '2026-09-01', weightKg: 90, heightCm: 178, protocol: 'POLLOCK_7', bodyFatPercent: 20,
  measurements: { WAIST: 92, ARM_FLEXED_RIGHT: 36, ARM_FLEXED_LEFT: 35.5 },
};

describe('conferência com a avaliação anterior', () => {
  it('evolução normal não avisa', () => {
    const now = { ...before, assessedOn: '2026-12-01', weightKg: 86, bodyFatPercent: 17.5, measurements: { WAIST: 88, ARM_FLEXED_RIGHT: 36.5, ARM_FLEXED_LEFT: 36 } };
    expect(assessmentConsistency(now, before)).toEqual([]);
  });
  it('peso que muda demais para o tempo passado', () => {
    const alerts = assessmentConsistency({ ...before, assessedOn: '2026-09-15', weightKg: 85 }, before);
    expect(alerts).toEqual([{ code: 'WEIGHT_JUMP', tone: 'warning', value: -5, days: 14 }]);
  });
  it('perímetro com salto grande (provável erro de fita)', () => {
    const alerts = assessmentConsistency({ ...before, assessedOn: '2026-10-01', measurements: { ...before.measurements, WAIST: 82 } }, before);
    expect(alerts).toEqual([{ code: 'MEASURE_JUMP', tone: 'warning', site: 'WAIST', value: -10 }]);
  });
  it('troca de protocolo: o % de gordura não é comparável', () => {
    const alerts = assessmentConsistency({ ...before, assessedOn: '2026-12-01', protocol: 'BIOIMPEDANCE', bodyFatPercent: 12 }, before);
    expect(codes(alerts)).toEqual(['PROTOCOL_CHANGED']);
  });
  it('altura de adulto mudando', () => {
    expect(codes(assessmentConsistency({ ...before, assessedOn: '2026-12-01', heightCm: 175 }, before))).toEqual(['HEIGHT_CHANGED']);
  });
  it('lado direito muito diferente do esquerdo, mesmo sem anterior', () => {
    const alerts = assessmentConsistency({ ...before, measurements: { THIGH_RIGHT: 60, THIGH_LEFT: 52 } }, null);
    expect(alerts).toEqual([{ code: 'SIDE_GAP', tone: 'warning', site: 'THIGH_RIGHT', value: 8 }]);
  });
});
