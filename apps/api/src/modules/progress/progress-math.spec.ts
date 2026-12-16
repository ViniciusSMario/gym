import { describe, expect, it } from 'vitest';
import { bucketByWeek, epley1Rm, goalDirection, goalProgress, mondayOf, weeksOnTarget } from './progress-math';

describe('Contas da evolução (Fase 5)', () => {
  it('1RM por Epley: 1 repetição é a própria carga; acima de 12 repetições não estima', () => {
    expect(epley1Rm(100, 1)).toBe(100);
    expect(epley1Rm(80, 10)).toBe(106.7);
    expect(epley1Rm(80, 15)).toBeNull();
    expect(epley1Rm(null, 10)).toBeNull();
  });

  it('semana começa na segunda e respeita o fuso da academia', () => {
    expect(mondayOf('2026-12-13')).toBe('2026-12-07'); // domingo → segunda anterior
    expect(mondayOf('2026-12-14')).toBe('2026-12-14');
    const now = new Date('2026-12-16T15:00:00Z'); // quarta
    // Domingo 13/12 às 23h em São Paulo = segunda 02h UTC: conta na semana de 07/12
    const { weekStarts, counts } = bucketByWeek(
      [new Date('2026-12-14T02:00:00Z'), new Date('2026-12-15T12:00:00Z'), new Date('2026-12-16T12:00:00Z'), new Date('2026-10-01T12:00:00Z')],
      3, now, 'America/Sao_Paulo');
    expect(weekStarts).toEqual(['2026-11-30', '2026-12-07', '2026-12-14']);
    expect(counts).toEqual([0, 1, 2]);
  });

  it('semanas seguidas na meta: a semana atual só conta se já cumpriu', () => {
    expect(weeksOnTarget([3, 3, 1, 3, 4, 1], 3)).toBe(2);
    expect(weeksOnTarget([3, 3, 1, 3, 4, 3], 3)).toBe(3);
    expect(weeksOnTarget([0, 0], 3)).toBe(0);
    expect(weeksOnTarget([5], null)).toBeNull();
  });

  it('meta: direção pelo valor inicial e progresso limitado a 0–100', () => {
    expect(goalDirection('WEIGHT', 90_000, 80_000)).toBe('DOWN');
    expect(goalDirection('WEIGHT', 60_000, 65_000)).toBe('UP'); // ganhar peso
    expect(goalDirection('LIFT', null, 100_000)).toBe('UP');
    expect(goalDirection('LIFT', 72_500, 72_000)).toBe('UP'); // meta abaixo do atual já está batida, não inverte
    expect(goalDirection('BODY_FAT', null, 150)).toBe('DOWN');
    expect(goalProgress('DOWN', 90, 80, 85)).toEqual({ progressPercent: 50, reached: false });
    expect(goalProgress('DOWN', 90, 80, 79)).toEqual({ progressPercent: 100, reached: true });
    expect(goalProgress('UP', 60, 100, 50)).toEqual({ progressPercent: 0, reached: false });
    expect(goalProgress('UP', null, 100, 70)).toEqual({ progressPercent: null, reached: false });
    expect(goalProgress('UP', 60, 100, null)).toEqual({ progressPercent: null, reached: false });
  });
});
