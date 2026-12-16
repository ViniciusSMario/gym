import { describe, expect, it } from 'vitest';
import { CreateWorkoutPlanSchema, LogWorkoutSessionSchema } from './workouts';

const EX = 'cmxexerciseid0000000000001';
const plan = (overrides: Record<string, unknown> = {}) => ({
  name: 'Hipertrofia A/B', goal: 'HYPERTROPHY', level: 'BEGINNER',
  days: [{ label: 'A', items: [{ exerciseId: EX, sets: 3, reps: '8-12', loadKg: 12.5 }] }],
  ...overrides,
});

describe('Contratos de treino (Fase 3)', () => {
  it('aceita ficha válida e preenche padrões (método normal, campos vazios como null)', () => {
    const parsed = CreateWorkoutPlanSchema.parse(plan());
    expect(parsed.days[0]!.items[0]).toMatchObject({ method: 'NORMAL', restSeconds: null, tempo: null, notes: null, loadKg: 12.5 });
    expect(parsed).toMatchObject({ startsOn: null, endsOn: null, notes: null });
  });

  it('recusa carga com 3 casas, letra repetida, dia sem exercício, datas invertidas e campo desconhecido', () => {
    const bad = [
      plan({ days: [{ label: 'A', items: [{ exerciseId: EX, sets: 3, reps: '10', loadKg: 10.125 }] }] }),
      plan({ days: [plan().days[0], plan().days[0]] }),
      plan({ days: [{ label: 'A', items: [] }] }),
      plan({ days: [{ label: 'a', items: plan().days[0]!.items }] }),
      plan({ startsOn: '2026-12-10', endsOn: '2026-12-01' }),
      plan({ organizationId: 'x' }),
      plan({ days: [{ label: 'A', items: [{ exerciseId: EX, sets: 21, reps: '10' }] }] }),
    ];
    for (const input of bad) expect(CreateWorkoutPlanSchema.safeParse(input).success).toBe(false);
  });

  it('registro de treino recusa série repetida no mesmo exercício e esforço fora de 1 a 10', () => {
    const base = { planId: EX, dayId: EX, sets: [{ itemId: EX, setNumber: 1, reps: 10, loadKg: 20 }] };
    expect(LogWorkoutSessionSchema.safeParse(base).success).toBe(true);
    expect(LogWorkoutSessionSchema.safeParse({ ...base, sets: [...base.sets, { itemId: EX, setNumber: 1, reps: 8 }] }).success).toBe(false);
    expect(LogWorkoutSessionSchema.safeParse({ ...base, perceivedEffort: 11 }).success).toBe(false);
    expect(LogWorkoutSessionSchema.safeParse({ ...base, sets: [] }).success).toBe(false);
  });
});
