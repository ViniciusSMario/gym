/** Contas puras da evolução do aluno (Fase 5), sem banco, para testar isoladas. */
import type { GoalDirection, GoalType } from '@shapeiro/contracts';
import { addDays, businessDateOf, diffDays } from '../../common/utils/business-time';

const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

/** 1RM estimado por Epley. Acima de 12 repetições a estimativa não é confiável: null. */
export function epley1Rm(loadKg: number | null, reps: number): number | null {
  if (loadKg === null || loadKg <= 0 || reps < 1 || reps > 12) return null;
  return round(reps === 1 ? loadKg : loadKg * (1 + reps / 30), 1);
}

/** Segunda-feira (YYYY-MM-DD) da semana de uma data de negócio. */
export function mondayOf(date: string): string {
  const dow = new Date(`${date}T00:00:00.000Z`).getUTCDay(); // 0 = domingo
  return addDays(date, -((dow + 6) % 7));
}

/** Conta eventos por semana (segunda a domingo) no fuso da academia, da mais antiga para a atual. */
export function bucketByWeek(instants: Date[], weeks: number, now: Date, timeZone: string): { weekStarts: string[]; counts: number[] } {
  const current = mondayOf(businessDateOf(now, timeZone));
  const first = addDays(current, -7 * (weeks - 1));
  const weekStarts = Array.from({ length: weeks }, (_, i) => addDays(first, 7 * i));
  const counts = new Array<number>(weeks).fill(0);
  for (const instant of instants) {
    const index = Math.floor(diffDays(first, businessDateOf(instant, timeZone)) / 7);
    if (index >= 0 && index < weeks) counts[index]! += 1;
  }
  return { weekStarts, counts };
}

/**
 * Semanas seguidas cumprindo a meta, da mais recente para trás. A semana atual só conta se já
 * cumpriu (ela ainda não acabou); se não cumpriu, a contagem começa na semana passada.
 */
export function weeksOnTarget(counts: number[], target: number | null): number | null {
  if (!target) return null;
  let index = counts.length - 1;
  if (index >= 0 && counts[index]! < target) index -= 1;
  let streak = 0;
  for (; index >= 0 && counts[index]! >= target; index -= 1) streak += 1;
  return streak;
}

/**
 * Direção da meta. Carga sempre sobe. Nas medidas do corpo, compara com o valor inicial (perder ou
 * ganhar peso, afinar cintura ou crescer braço); sem valor inicial, peso e gordura descem e o resto sobe.
 */
export function goalDirection(type: GoalType, start: number | null, target: number): GoalDirection {
  if (type === 'LIFT') return 'UP';
  if (start !== null && start !== target) return target < start ? 'DOWN' : 'UP';
  return type === 'WEIGHT' || type === 'BODY_FAT' ? 'DOWN' : 'UP';
}

export function goalProgress(direction: GoalDirection, start: number | null, target: number, current: number | null):
  { progressPercent: number | null; reached: boolean } {
  if (current === null) return { progressPercent: null, reached: false };
  const reached = direction === 'DOWN' ? current <= target : current >= target;
  if (reached) return { progressPercent: 100, reached };
  if (start === null || start === target) return { progressPercent: null, reached };
  const done = direction === 'DOWN' ? (start - current) / (start - target) : (current - start) / (target - start);
  return { progressPercent: Math.round(Math.min(100, Math.max(0, done * 100))), reached };
}
