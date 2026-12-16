/**
 * Acompanhamento do aluno: o que a ficha avisa (reavaliação, sumiço, treino vencido, atraso)
 * e se uma mudança no corpo é boa ou ruim para o objetivo dele. Funções puras, usadas pela tela
 * e testadas aqui, para a regra ficar num lugar só.
 */
import type { BusinessRuleValues } from './business-rules';
import type { BodySite } from './assessments';
import type { WorkoutGoal } from './workouts';
import type { ModalityCategory } from './plans';
import { daysBetween } from './finance';

/**
 * Modalidades em que o aluno treina por ficha montada pelo professor. Plano sem modalidade
 * (musculação livre) também conta. CrossFit, pilates, dança, lutas etc. seguem a aula do dia,
 * então não faz sentido cobrar "sem treino montado" de quem só tem essas.
 */
export const WORKOUT_SHEET_CATEGORIES: readonly ModalityCategory[] = ['STRENGTH', 'POWERLIFTING', 'PERSONAL', 'CUSTOM'];

/** O plano (pelas categorias das modalidades dele) pede ficha de treino? */
export function usesWorkoutSheet(categories: readonly ModalityCategory[]): boolean {
  return categories.length === 0 || categories.some((c) => WORKOUT_SHEET_CATEGORIES.includes(c));
}

/** Áreas de treino em que a pessoa da equipe pode prescrever e lançar (ADR-024). */
export interface TrainingAreas { workouts: boolean; crossfit: boolean }

/**
 * Professor trabalha na área das especialidades dele: musculação (musculação, powerlifting, personal ou livre)
 * monta ficha e exercício; CrossFit monta WOD e lança resultado. Sem especialidade cadastrada = sem restrição
 * (academia pequena, professor faz tudo). Dono, gestor e os outros papéis não são limitados por especialidade.
 * Avaliação física não depende de área: qualquer professor avalia.
 */
export function trainingAreasOf(roleCode: string, specialties: readonly ModalityCategory[]): TrainingAreas {
  if (roleCode !== 'INSTRUCTOR' || specialties.length === 0) return { workouts: true, crossfit: true };
  return { workouts: specialties.some((c) => WORKOUT_SHEET_CATEGORIES.includes(c)), crossfit: specialties.includes('CROSSFIT') };
}

export type FollowUpTone = 'critical' | 'warning' | 'info';
export type FollowUpCode =
  | 'NO_ASSESSMENT' | 'REASSESSMENT_DUE' | 'ABSENT' | 'NEVER_CAME'
  | 'NO_WORKOUT' | 'WORKOUT_RENEWAL' | 'OVERDUE' | 'GOAL_LATE' | 'NO_PLAN';

export interface FollowUpAlert {
  code: FollowUpCode;
  tone: FollowUpTone;
  /** Dias de atraso/ausência, quando a regra conta dias. */
  days?: number;
  /** Quantidade (cobranças vencidas, metas atrasadas). */
  count?: number;
  amountCents?: number;
}

export interface FollowUpInput {
  today: string;
  memberSince: string;
  hasLivePlan: boolean;
  lastAssessmentOn: string | null;
  /** Último treino registrado ou check-in, o que for mais recente. */
  lastVisitOn: string | null;
  /** Algum plano em vigor pede ficha de treino (ver `usesWorkoutSheet`). */
  needsWorkout: boolean;
  /** Treino ativo do aluno (null = sem treino montado). */
  activeWorkout: { startsOn: string | null; createdOn: string } | null;
  overdue: { count: number; amountCents: number };
  lateGoals: number;
}

type FollowUpRules = Pick<BusinessRuleValues, 'reassessmentIntervalDays' | 'memberAbsenceAlertDays' | 'workoutRenewalDays'>;

const ORDER: Record<FollowUpTone, number> = { critical: 0, warning: 1, info: 2 };

/** Avisos da ficha, do mais grave para o mais leve. Aluno sem plano só recebe o aviso de plano. */
export function memberFollowUpAlerts(input: FollowUpInput, rules: FollowUpRules): FollowUpAlert[] {
  const alerts: FollowUpAlert[] = [];
  if (input.overdue.count > 0) alerts.push({ code: 'OVERDUE', tone: 'critical', count: input.overdue.count, amountCents: input.overdue.amountCents });
  if (!input.hasLivePlan) {
    alerts.push({ code: 'NO_PLAN', tone: 'warning' });
    return alerts;
  }

  const since = daysBetween(input.memberSince, input.today);
  if (input.lastVisitOn) {
    const away = daysBetween(input.lastVisitOn, input.today);
    if (away >= rules.memberAbsenceAlertDays) alerts.push({ code: 'ABSENT', tone: away >= rules.memberAbsenceAlertDays * 2 ? 'critical' : 'warning', days: away });
  } else if (since >= rules.memberAbsenceAlertDays) {
    alerts.push({ code: 'NEVER_CAME', tone: 'critical', days: since });
  }

  if (!input.lastAssessmentOn) alerts.push({ code: 'NO_ASSESSMENT', tone: 'warning' });
  else {
    const late = daysBetween(input.lastAssessmentOn, input.today) - rules.reassessmentIntervalDays;
    if (late >= 0) alerts.push({ code: 'REASSESSMENT_DUE', tone: late > 30 ? 'critical' : 'warning', days: late });
  }

  if (!input.activeWorkout) {
    if (input.needsWorkout) alerts.push({ code: 'NO_WORKOUT', tone: 'warning' });
  } else {
    const age = daysBetween(input.activeWorkout.startsOn ?? input.activeWorkout.createdOn, input.today);
    if (age >= rules.workoutRenewalDays) alerts.push({ code: 'WORKOUT_RENEWAL', tone: 'info', days: age });
  }

  if (input.lateGoals > 0) alerts.push({ code: 'GOAL_LATE', tone: 'info', count: input.lateGoals });
  return alerts.sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
}

/** Aviso que pertence a um módulo: com o módulo desligado, o aviso não existe (ADR-024). */
const FOLLOW_UP_MODULE: Partial<Record<FollowUpCode, 'assessments' | 'workouts'>> = {
  NO_ASSESSMENT: 'assessments', REASSESSMENT_DUE: 'assessments', NO_WORKOUT: 'workouts', WORKOUT_RENEWAL: 'workouts',
};

export function alertsForModules<T extends { code: FollowUpCode }>(alerts: T[], enabledModules: readonly string[]): T[] {
  return alerts.filter((a) => { const mod = FOLLOW_UP_MODULE[a.code]; return !mod || enabledModules.includes(mod); });
}

// --- Perdas e ganhos ---------------------------------------------------------------------------

export type EvolutionMetric = 'weight' | 'bodyFat' | 'leanMass' | 'fatMass' | 'bmi' | 'waistHip' | BodySite;
/** good = foi para o lado que o objetivo quer; bad = o contrário; neutral = tanto faz ou mudança mínima. */
export type EvolutionTone = 'good' | 'bad' | 'neutral';

const BUILD: WorkoutGoal[] = ['HYPERTROPHY', 'STRENGTH'];
const LOSE: WorkoutGoal[] = ['WEIGHT_LOSS', 'CONDITIONING'];
const CENTRAL = new Set<EvolutionMetric>(['WAIST', 'ABDOMEN', 'HIPS']);
const MUSCLE = new Set<EvolutionMetric>([
  'SHOULDERS', 'CHEST', 'ARM_RELAXED_RIGHT', 'ARM_RELAXED_LEFT', 'ARM_FLEXED_RIGHT', 'ARM_FLEXED_LEFT',
  'FOREARM_RIGHT', 'FOREARM_LEFT', 'THIGH_RIGHT', 'THIGH_LEFT', 'CALF_RIGHT', 'CALF_LEFT',
]);
/** Abaixo disso a mudança é ruído de medida (kg, p.p., cm). */
const NOISE: Partial<Record<EvolutionMetric, number>> = { weight: 0.3, bodyFat: 0.3, leanMass: 0.2, fatMass: 0.2, bmi: 0.1, waistHip: 0.005 };

/** Quer que o número suba (1), desça (−1) ou tanto faz (0), dado o objetivo do aluno. */
export function desiredDirection(metric: EvolutionMetric, goal: WorkoutGoal | null): 1 | -1 | 0 {
  if (metric === 'bodyFat' || metric === 'fatMass' || metric === 'waistHip') return -1;
  if (metric === 'leanMass') return 1;
  if (CENTRAL.has(metric)) return -1;
  if (metric === 'weight' || metric === 'bmi') return goal && LOSE.includes(goal) ? -1 : goal && BUILD.includes(goal) ? 1 : 0;
  if (MUSCLE.has(metric)) return goal && BUILD.includes(goal) ? 1 : 0;
  return 0;
}

export function evolutionTone(metric: EvolutionMetric, delta: number, goal: WorkoutGoal | null): EvolutionTone {
  if (Math.abs(delta) < (NOISE[metric] ?? 0.3)) return 'neutral';
  const want = desiredDirection(metric, goal);
  if (want === 0) return 'neutral';
  return Math.sign(delta) === want ? 'good' : 'bad';
}
