import { describe, expect, it } from 'vitest';
import { DEFAULT_BUSINESS_RULES } from './business-rules';
import { daysBetween } from './finance';
import { evolutionTone, memberFollowUpAlerts, usesWorkoutSheet, type FollowUpInput } from './follow-up';

const base: FollowUpInput = {
  today: '2026-12-13', memberSince: '2026-06-01', hasLivePlan: true, needsWorkout: true,
  lastAssessmentOn: '2026-11-01', lastVisitOn: '2026-12-12',
  activeWorkout: { startsOn: '2026-11-20', createdOn: '2026-11-20' },
  overdue: { count: 0, amountCents: 0 }, lateGoals: 0,
};
const codes = (input: Partial<FollowUpInput>) => memberFollowUpAlerts({ ...base, ...input }, DEFAULT_BUSINESS_RULES).map((a) => a.code);

describe('acompanhamento do aluno', () => {
  it('conta dias entre datas', () => {
    expect(daysBetween('2026-12-01', '2026-12-13')).toBe(12);
    expect(daysBetween('2026-03-01', '2026-03-31')).toBe(30);
  });

  it('aluno em dia não gera aviso', () => {
    expect(codes({})).toEqual([]);
  });

  it('reavaliação vence no intervalo da academia (padrão 90 dias)', () => {
    expect(codes({ lastAssessmentOn: '2026-09-15' })).toEqual([]);
    const [alert] = memberFollowUpAlerts({ ...base, lastAssessmentOn: '2026-09-14' }, DEFAULT_BUSINESS_RULES);
    expect(alert).toMatchObject({ code: 'REASSESSMENT_DUE', tone: 'warning', days: 0 });
    expect(memberFollowUpAlerts({ ...base, lastAssessmentOn: '2026-07-01' }, DEFAULT_BUSINESS_RULES)[0]!.tone).toBe('critical');
    expect(codes({ lastAssessmentOn: null })).toEqual(['NO_ASSESSMENT']);
  });

  it('respeita o intervalo configurado', () => {
    const alerts = memberFollowUpAlerts({ ...base, lastAssessmentOn: '2026-11-01' }, { ...DEFAULT_BUSINESS_RULES, reassessmentIntervalDays: 30 });
    expect(alerts.map((a) => a.code)).toEqual(['REASSESSMENT_DUE']);
  });

  it('aluno sumido: aviso no limite, grave no dobro', () => {
    expect(codes({ lastVisitOn: '2026-12-04' })).toEqual([]);
    expect(memberFollowUpAlerts({ ...base, lastVisitOn: '2026-12-03' }, DEFAULT_BUSINESS_RULES)[0]).toMatchObject({ code: 'ABSENT', tone: 'warning', days: 10 });
    expect(memberFollowUpAlerts({ ...base, lastVisitOn: '2026-11-20' }, DEFAULT_BUSINESS_RULES)[0]!.tone).toBe('critical');
    expect(codes({ lastVisitOn: null, memberSince: '2026-12-10' })).toEqual([]);
    expect(codes({ lastVisitOn: null })).toEqual(['NEVER_CAME']);
  });

  it('treino: sem treino e treino para trocar', () => {
    expect(codes({ activeWorkout: null })).toEqual(['NO_WORKOUT']);
    expect(codes({ activeWorkout: { startsOn: '2026-10-14', createdOn: '2026-10-14' } })).toEqual(['WORKOUT_RENEWAL']);
    expect(codes({ activeWorkout: { startsOn: null, createdOn: '2026-10-20' } })).toEqual([]);
  });

  it('só cobra ficha de quem tem plano com musculação', () => {
    expect(usesWorkoutSheet([])).toBe(true);
    expect(usesWorkoutSheet(['CROSSFIT'])).toBe(false);
    expect(usesWorkoutSheet(['PILATES', 'DANCE'])).toBe(false);
    expect(usesWorkoutSheet(['CROSSFIT', 'STRENGTH'])).toBe(true);
    expect(codes({ activeWorkout: null, needsWorkout: false })).toEqual([]);
    // quem tem ficha mesmo sem precisar ainda é lembrado de trocar
    expect(codes({ needsWorkout: false, activeWorkout: { startsOn: '2026-10-14', createdOn: '2026-10-14' } })).toEqual(['WORKOUT_RENEWAL']);
  });

  it('atraso vem primeiro; sem plano só avisa o plano', () => {
    expect(codes({ overdue: { count: 2, amountCents: 23980 }, activeWorkout: null })).toEqual(['OVERDUE', 'NO_WORKOUT']);
    expect(codes({ hasLivePlan: false, lastAssessmentOn: null, activeWorkout: null })).toEqual(['NO_PLAN']);
  });
});

describe('perdas e ganhos conforme o objetivo', () => {
  it('gordura cair é sempre bom; massa magra subir é sempre bom', () => {
    expect(evolutionTone('bodyFat', -2, 'HYPERTROPHY')).toBe('good');
    expect(evolutionTone('bodyFat', 1.5, null)).toBe('bad');
    expect(evolutionTone('leanMass', 1.2, 'WEIGHT_LOSS')).toBe('good');
  });

  it('peso depende do objetivo', () => {
    expect(evolutionTone('weight', -3, 'WEIGHT_LOSS')).toBe('good');
    expect(evolutionTone('weight', -3, 'HYPERTROPHY')).toBe('bad');
    expect(evolutionTone('weight', 2, 'HYPERTROPHY')).toBe('good');
    expect(evolutionTone('weight', 2, 'HEALTH')).toBe('neutral');
  });

  it('cintura descer é bom; braço subir só conta para hipertrofia/força', () => {
    expect(evolutionTone('WAIST', -3, 'HYPERTROPHY')).toBe('good');
    expect(evolutionTone('ARM_FLEXED_RIGHT', 1, 'HYPERTROPHY')).toBe('good');
    expect(evolutionTone('ARM_FLEXED_RIGHT', 1, 'WEIGHT_LOSS')).toBe('neutral');
  });

  it('mudança mínima é ruído', () => {
    expect(evolutionTone('weight', -0.2, 'WEIGHT_LOSS')).toBe('neutral');
    expect(evolutionTone('WAIST', -0.1, null)).toBe('neutral');
  });
});
