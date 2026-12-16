import { describe, expect, it } from 'vitest';
import { CreateGoalSchema, SaveTrainingProfileSchema, UpdateGoalSchema } from './progress';

const ID = 'cmxmemberid000000000000001';

describe('Metas e objetivo (Fase 5)', () => {
  it('cada tipo de meta exige o que precisa e recusa o que não é dele', () => {
    const ok = [
      { memberId: ID, type: 'WEIGHT', targetValue: 80.5, deadline: '2027-03-01' },
      { memberId: ID, type: 'MEASUREMENT', site: 'WAIST', targetValue: 80 },
      { memberId: ID, type: 'LIFT', exerciseId: ID, targetValue: 100 },
      { memberId: ID, type: 'CUSTOM', title: 'Correr 5 km' },
    ];
    for (const input of ok) expect(CreateGoalSchema.safeParse(input).success).toBe(true);
    const bad = [
      { memberId: ID, type: 'WEIGHT' },
      { memberId: ID, type: 'CUSTOM' },
      { memberId: ID, type: 'MEASUREMENT', targetValue: 80 },
      { memberId: ID, type: 'WEIGHT', site: 'WAIST', targetValue: 80 },
      { memberId: ID, type: 'LIFT', targetValue: 100 },
      { memberId: ID, type: 'BODY_FAT', targetValue: 75 },
      { memberId: ID, type: 'WEIGHT', targetValue: 80.555 },
      { memberId: ID, type: 'WEIGHT', targetValue: 80, deadline: '01/03/2027' },
    ];
    for (const input of bad) expect(CreateGoalSchema.safeParse(input).success).toBe(false);
  });

  it('na edição, campo ausente não mexe e texto vazio limpa', () => {
    expect(UpdateGoalSchema.parse({ status: 'ACHIEVED' })).toEqual({ status: 'ACHIEVED' });
    expect(UpdateGoalSchema.parse({ notes: '' })).toEqual({ notes: null });
    expect(UpdateGoalSchema.safeParse({}).success).toBe(false);
  });

  it('meta semanal entre 1 e 7 treinos', () => {
    expect(SaveTrainingProfileSchema.safeParse({ goal: 'CROSSFIT', weeklyTarget: 5, notes: null }).success).toBe(true);
    expect(SaveTrainingProfileSchema.safeParse({ goal: null, weeklyTarget: 8, notes: null }).success).toBe(false);
  });
});
