import { describe, expect, it } from 'vitest';
import {
  benchmarkKey, BENCHMARK_PRESETS, formatScore, rankResults, resultIssues, SaveWodResultSchema, SaveWodSchema, wodTimer, wodTotalMs,
  type WodScore,
} from './crossfit';

const score = (s: Partial<WodScore>): WodScore => ({ division: 'RX', timeSeconds: null, capped: false, rounds: null, reps: null, loadKg: null, ...s });
const base = { date: '2026-12-14', title: 'WOD', description: '21-15-9' };

describe('CrossFit (Fase 6)', () => {
  it('WOD: cada formato exige os próprios tempos e descarta os dos outros', () => {
    expect(SaveWodSchema.safeParse({ ...base, type: 'AMRAP', scoreType: 'ROUNDS_REPS' }).success).toBe(false);
    expect(SaveWodSchema.safeParse({ ...base, type: 'EMOM', scoreType: 'NONE', intervalSeconds: 60 }).success).toBe(false);
    expect(SaveWodSchema.safeParse({ ...base, type: 'FOR_TIME', scoreType: 'ROUNDS_REPS' }).success).toBe(false);
    const amrap = SaveWodSchema.parse({ ...base, type: 'AMRAP', scoreType: 'ROUNDS_REPS', durationSeconds: 1200, timeCapSeconds: 600, rounds: 3 });
    expect(amrap).toMatchObject({ durationSeconds: 1200, timeCapSeconds: null, rounds: null });
    for (const { name, ...preset } of BENCHMARK_PRESETS) {
      expect(SaveWodSchema.safeParse({ ...base, ...preset, title: name, benchmarkName: name }).success).toBe(true);
    }
  });

  it('benchmark com acento ou caixa diferente é o mesmo', () => {
    expect(benchmarkKey('  Fran ')).toBe(benchmarkKey('fran'));
    expect(benchmarkKey('Ísabel')).toBe('isabel');
  });

  it('resultado: confere contra a pontuação e o tempo limite', () => {
    const r = (input: object) => SaveWodResultSchema.parse({ memberId: 'm1', division: 'RX', ...input });
    expect(resultIssues('TIME', 600, r({ timeSeconds: 245 }))).toEqual([]);
    expect(resultIssues('TIME', 600, r({ timeSeconds: 700 }))[0]!.field).toBe('timeSeconds');
    expect(resultIssues('TIME', 600, r({ capped: true }))[0]!.field).toBe('reps');
    expect(resultIssues('TIME', null, r({ capped: true, reps: 40 }))[0]!.field).toBe('capped');
    expect(resultIssues('ROUNDS_REPS', null, r({ reps: 3 }))[0]!.field).toBe('rounds');
    expect(resultIssues('LOAD', null, r({}))[0]!.field).toBe('loadKg');
    expect(resultIssues('NONE', null, r({}))).toEqual([]);
  });

  it('ranking: RX na frente, tempo menor ganha, quem estourou o tempo vai para o fim, empate divide a posição', () => {
    const ranked = rankResults('TIME', [
      score({ timeSeconds: 300 }), score({ capped: true, reps: 70 }), score({ timeSeconds: 250 }),
      score({ timeSeconds: 300 }), score({ division: 'SCALED', timeSeconds: 100 }), score({ capped: true, reps: 80 }),
    ]);
    expect(ranked.map((r) => [r.division, r.timeSeconds ?? `cap${r.reps}`, r.rank])).toEqual([
      ['RX', 250, 1], ['RX', 300, 2], ['RX', 300, 2], ['RX', 'cap80', 4], ['RX', 'cap70', 5], ['SCALED', 100, 6],
    ]);
    expect(rankResults('ROUNDS_REPS', [score({ rounds: 10, reps: 5 }), score({ rounds: 11, reps: 0 })]).map((r) => r.rounds)).toEqual([11, 10]);
    expect(rankResults('NONE', [score({}), score({})]).every((r) => r.rank === null)).toBe(true);
  });

  it('placar em texto', () => {
    expect(formatScore('TIME', score({ timeSeconds: 272 }))).toBe('4:32');
    expect(formatScore('TIME', score({ timeSeconds: 3725 }))).toBe('1:02:05');
    expect(formatScore('TIME', score({ capped: true, reps: 45 }))).toBe('CAP + 45 reps');
    expect(formatScore('ROUNDS_REPS', score({ rounds: 12, reps: 8 }))).toBe('12 + 8');
    expect(formatScore('LOAD', score({ loadKg: 102.5 }))).toBe('102,5 kg');
  });

  it('cronômetro: contagem inicial, AMRAP regressivo, EMOM por rodada, Tabata trabalho/descanso, For Time progressivo', () => {
    const none = { timeCapSeconds: null, durationSeconds: null, intervalSeconds: null, rounds: null, workSeconds: null, restSeconds: null };
    expect(wodTimer({ ...none, type: 'AMRAP', durationSeconds: 1200 }, 3000)).toMatchObject({ phase: 'countdown', displayMs: 7000 });
    expect(wodTimer({ ...none, type: 'AMRAP', durationSeconds: 1200 }, 10_000 + 60_000)).toMatchObject({ phase: 'work', displayMs: 1_140_000, countsDown: true });
    expect(wodTimer({ ...none, type: 'AMRAP', durationSeconds: 1200 }, 10_000 + 1_300_000)).toMatchObject({ phase: 'done', displayMs: 0 });

    const emom = { ...none, type: 'EMOM' as const, intervalSeconds: 60, rounds: 10 };
    expect(wodTimer(emom, 10_000 + 125_000)).toMatchObject({ phase: 'work', round: 3, displayMs: 55_000 });
    expect(wodTotalMs(emom)).toBe(600_000);

    const tabata = { ...none, type: 'TABATA' as const, workSeconds: 20, restSeconds: 10, rounds: 8 };
    expect(wodTotalMs(tabata)).toBe(230_000); // sem o último descanso
    expect(wodTimer(tabata, 10_000 + 5_000)).toMatchObject({ phase: 'work', round: 1, displayMs: 15_000 });
    expect(wodTimer(tabata, 10_000 + 25_000)).toMatchObject({ phase: 'rest', round: 1, displayMs: 5_000 });
    expect(wodTimer(tabata, 10_000 + 31_000)).toMatchObject({ phase: 'work', round: 2 });
    expect(wodTimer(tabata, 10_000 + 230_000)).toMatchObject({ phase: 'done', round: 8 });

    expect(wodTimer({ ...none, type: 'FOR_TIME', timeCapSeconds: 600 }, 10_000 + 90_000)).toMatchObject({ phase: 'work', displayMs: 90_000, countsDown: false });
    expect(wodTimer({ ...none, type: 'FOR_TIME', timeCapSeconds: 600 }, 10_000 + 700_000)).toMatchObject({ phase: 'done', displayMs: 600_000 });
    expect(wodTimer({ ...none, type: 'FOR_TIME' }, 10_000 + 9_999_000)).toMatchObject({ phase: 'work', totalMs: null });
  });
});
