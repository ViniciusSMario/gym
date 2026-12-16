/**
 * Início da equipe: um painel por função. A API devolve só os blocos que a pessoa pode ver
 * (recepção, professor, dono/gestor); o bloco sem permissão volta `null`.
 */
import { z } from 'zod';
import { EntityIdSchema, IsoDateSchema, IsoDateTimeSchema } from './common';

const count = z.number().int().min(0);
const cents = z.number().int();

export const HomeMemberSchema = z.object({ id: EntityIdSchema, name: z.string(), avatarUrl: z.string().nullable() });
export type HomeMember = z.infer<typeof HomeMemberSchema>;

const DayCountSchema = z.object({ date: IsoDateSchema, count });

export const HomeCheckInsSchema = z.object({
  /** Entradas liberadas hoje (normais + liberações manuais). */
  today: count,
  /** Mesmo dia da semana passada, até o mesmo horário: base de comparação justa. */
  sameTimeLastWeek: count,
  /** Entradas de hoje por hora (0–23), no fuso da academia. */
  byHour: z.array(count).length(24),
  /** Últimas tentativas de entrada, inclusive as barradas. */
  recent: z.array(z.object({ member: HomeMemberSchema, at: IsoDateTimeSchema, allowed: z.boolean(), manual: z.boolean() })),
  /** Entradas por dia nos últimos 7 dias (o último é hoje). */
  week: z.array(DayCountSchema).length(7),
  /** Entradas por dia do mês corrente, até hoje. */
  month: z.array(DayCountSchema),
});
export type HomeCheckIns = z.infer<typeof HomeCheckInsSchema>;

export const HomeDeskSchema = z.object({
  dueToday: z.object({
    count, cents,
    items: z.array(z.object({ chargeId: EntityIdSchema, member: HomeMemberSchema, description: z.string(), cents })),
  }),
  /** Em aberto e vencidas, agrupadas por aluno (quem deve há mais tempo primeiro). */
  overdue: z.object({
    count, members: count, cents,
    items: z.array(z.object({ member: HomeMemberSchema, count, cents, oldestDueDate: IsoDateSchema, days: count })),
  }),
  /** Planos sem renovação automática que acabam nos próximos 7 dias: hora de oferecer a renovação. */
  expiring: z.array(z.object({ member: HomeMemberSchema, planName: z.string(), endsOn: IsoDateSchema, daysLeft: count })),
  birthdays: z.array(z.object({ member: HomeMemberSchema, age: count.nullable() })),
});
export type HomeDesk = z.infer<typeof HomeDeskSchema>;

export const HOME_COACH_CODES = ['ABSENT', 'NEVER_CAME', 'REASSESSMENT_DUE', 'NO_ASSESSMENT', 'NO_WORKOUT', 'WORKOUT_RENEWAL'] as const;
export const HomeCoachCodeSchema = z.enum(HOME_COACH_CODES);
export type HomeCoachCode = z.infer<typeof HomeCoachCodeSchema>;

export const HomeCoachSchema = z.object({
  /** Alunos com plano em vigor (a base do acompanhamento). */
  activeMembers: count,
  counts: z.record(HomeCoachCodeSchema, count),
  /** Um item por aluno, com todos os avisos dele; mais grave primeiro. */
  attention: z.array(z.object({
    member: HomeMemberSchema,
    alerts: z.array(z.object({ code: HomeCoachCodeSchema, tone: z.enum(['critical', 'warning', 'info']), days: count.optional() })),
  })),
  attentionTotal: count,
  assessmentsThisMonth: count,
  assessmentsPrevMonth: count,
  /** Treinos registrados por dia nos últimos 7 dias. */
  sessionsWeek: z.array(DayCountSchema).length(7),
  /** Avaliações dos próximos 7 dias pela regra de reavaliação (já vencidas ficam em `attention`). */
  reassessSoon: z.array(z.object({ member: HomeMemberSchema, dueOn: IsoDateSchema })),
});
export type HomeCoach = z.infer<typeof HomeCoachSchema>;

export const HomeBusinessSchema = z.object({
  activeMembers: count,
  /** Ativos há 30 dias, para a variação. */
  activeMembers30dAgo: count,
  newThisMonth: count,
  newPrevMonth: count,
  cancellationsThisMonth: count,
  cancellationsPrevMonth: count,
  /** Ativos que entraram na academia nos últimos 30 dias (0–100). */
  engagedPercent: z.number().min(0).max(100),
  /** Recebido líquido (menos estornos) mês a mês, os últimos 6 (o último é o mês corrente). */
  revenueMonths: z.array(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), cents })).length(6),
  /** Recebido até hoje e no mesmo período do mês passado. */
  revenueToDateCents: cents,
  revenuePrevToDateCents: cents,
  overdueCents: cents,
  overdueMembers: count,
  planMix: z.array(z.object({ planName: z.string(), count })),
});
export type HomeBusiness = z.infer<typeof HomeBusinessSchema>;

export const HomeSummarySchema = z.object({
  today: IsoDateSchema,
  timezone: z.string(),
  checkIns: HomeCheckInsSchema.nullable(),
  desk: HomeDeskSchema.nullable(),
  coach: HomeCoachSchema.nullable(),
  business: HomeBusinessSchema.nullable(),
});
export type HomeSummary = z.infer<typeof HomeSummarySchema>;

/** Variação percentual inteira; null quando não há base (anterior zero). */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
