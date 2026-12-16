import { describe, expect, it } from 'vitest';
import { ageOnDate, bmiCategory, bodyComposition, CreateAssessmentSchema, REGION_SITES, skinfoldBodyFat, waistHipRisk } from './assessments';

const ID = 'cmxmemberid000000000000001';

describe('Avaliação física (Fase 4)', () => {
  it('idade na data da avaliação considera se já fez aniversário', () => {
    expect(ageOnDate('1990-06-15', '2026-06-14')).toBe(35);
    expect(ageOnDate('1990-06-15', '2026-06-15')).toBe(36);
  });

  it('Jackson & Pollock + Siri batem com valores de referência', () => {
    const seven = { CHEST: 10, MIDAXILLARY: 12, TRICEPS: 9, SUBSCAPULAR: 14, ABDOMINAL: 20, SUPRAILIAC: 15, THIGH: 13 };
    expect(skinfoldBodyFat('POLLOCK_7', 'MALE', 36, seven)).toBe(14.4);
    expect(skinfoldBodyFat('POLLOCK_3', 'FEMALE', 30, { TRICEPS: 18, SUPRAILIAC: 14, THIGH: 25 })).toBe(23.1);
    expect(skinfoldBodyFat('POLLOCK_3', 'MALE', 30, { CHEST: 10 })).toBeNull(); // falta dobra
    expect(skinfoldBodyFat('POLLOCK_7', 'MALE', null, seven)).toBeNull(); // sem idade
  });

  it('composição: IMC, massas e cintura/quadril; bioimpedância usa o valor digitado', () => {
    expect(bodyComposition({
      sex: 'FEMALE', age: 30, weightKg: 60, heightCm: 165, protocol: 'BIOIMPEDANCE', bodyFatPercentInput: 25,
      skinfolds: {}, measurements: { WAIST: 70, HIPS: 98 },
    })).toEqual({ bmi: 22, bodyFatPercent: 25, fatMassKg: 15, leanMassKg: 45, waistHipRatio: 0.71, skinfoldSumMm: null });
    expect(bodyComposition({ sex: 'MALE', age: null, weightKg: null, heightCm: 180, protocol: 'NONE', bodyFatPercentInput: null, skinfolds: {}, measurements: {} }))
      .toMatchObject({ bmi: null, bodyFatPercent: null, fatMassKg: null });
  });

  it('valida protocolo, bioimpedância, pressão, casas decimais e campos desconhecidos', () => {
    const ok = { memberId: ID, assessedOn: '2026-12-01', sex: 'MALE', weightKg: 80.5, measurements: { WAIST: 85.5 } };
    expect(CreateAssessmentSchema.safeParse(ok).success).toBe(true);
    const bad = [
      { ...ok, protocol: 'POLLOCK_3', skinfolds: { CHEST: 10, ABDOMINAL: 20 } },
      { ...ok, protocol: 'BIOIMPEDANCE' },
      { ...ok, bodyFatPercentInput: 20 },
      { ...ok, systolic: 120 },
      { ...ok, systolic: 80, diastolic: 90 },
      { ...ok, measurements: { WAIST: 85.55 } },
      { ...ok, measurements: { ELBOW: 30 } },
      { ...ok, anamnesis: { parq: [true] } },
      { ...ok, extra: 1 },
    ];
    for (const input of bad) expect(CreateAssessmentSchema.safeParse(input).success).toBe(false);
  });

  it('cada região do manequim tem pelo menos um ponto de medida', () => {
    expect(Object.values(REGION_SITES).every((sites) => sites.length > 0)).toBe(true);
    expect(REGION_SITES.UPPER_ARM_RIGHT).toEqual(['ARM_RELAXED_RIGHT', 'ARM_FLEXED_RIGHT']);
  });
});

describe('Laudo: classificações da OMS', () => {
  it('IMC cai na faixa certa, com o limite indo para a faixa de cima', () => {
    expect(bmiCategory(18.4)).toBe('UNDERWEIGHT');
    expect(bmiCategory(18.5)).toBe('NORMAL');
    expect(bmiCategory(24.9)).toBe('NORMAL');
    expect(bmiCategory(25)).toBe('OVERWEIGHT');
    expect(bmiCategory(29.4)).toBe('OVERWEIGHT');
    expect(bmiCategory(30)).toBe('OBESE_1');
    expect(bmiCategory(35)).toBe('OBESE_2');
    expect(bmiCategory(40)).toBe('OBESE_3');
    expect(bmiCategory(null)).toBeNull();
    expect(bmiCategory(0)).toBeNull();
  });

  it('cintura/quadril: risco só acima do corte de cada sexo', () => {
    expect(waistHipRisk('MALE', 0.9)).toBe('LOW');
    expect(waistHipRisk('MALE', 0.91)).toBe('HIGH');
    expect(waistHipRisk('FEMALE', 0.85)).toBe('LOW');
    expect(waistHipRisk('FEMALE', 0.86)).toBe('HIGH');
    expect(waistHipRisk('FEMALE', null)).toBeNull();
  });
});
