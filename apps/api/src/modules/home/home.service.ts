import { Injectable } from '@nestjs/common';
import {
  HOME_COACH_CODES, PERMISSIONS, alertsForModules, memberFollowUpAlerts, usesWorkoutSheet,
  type HomeBusiness, type HomeCheckIns, type HomeCoach, type HomeCoachCode, type HomeDesk, type HomeMember, type HomeSummary,
} from '@shapeiro/contracts';
import type { AuthenticatedUser } from '../../common/types/request-context';
import {
  addDays, ageOn, businessDateOf, businessHourOf, dateColumnToBusinessDate, diffDays, startOfBusinessDay,
} from '../../common/utils/business-time';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessRulesService } from '../business-rules/business-rules.service';

const CHECK_IN = ['access.check_in', 'access.manual_override'];
const LIVE_STATUSES = ['PENDING', 'ACTIVE', 'PAST_DUE', 'FROZEN'] as const;
const DAY = 86_400_000;
const LIST = 8;

type MemberRow = { id: string; fullName: string; socialName: string | null; avatarUrl: string | null };
const ref = (m: MemberRow): HomeMember => ({ id: m.id, name: m.socialName || m.fullName, avatarUrl: m.avatarUrl });
const MEMBER_SELECT = { id: true, fullName: true, socialName: true, avatarUrl: true } as const;
const monthOf = (date: string) => date.slice(0, 7);
const firstOfMonth = (date: string) => `${monthOf(date)}-01`;
function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * Início da equipe (um painel por função). Cada bloco só é montado para quem tem a permissão dele,
 * então a recepção nunca vê faturamento e o professor nunca vê cobrança.
 */
@Injectable()
export class HomeService {
  constructor(private readonly prisma: PrismaService, private readonly rules: BusinessRulesService) {}

  async summary(organizationId: string, user: AuthenticatedUser): Promise<HomeSummary> {
    const can = (p: string) => user.permissions.includes(p as never);
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    const tz = org?.timezone ?? 'America/Sao_Paulo';
    const now = new Date();
    const today = businessDateOf(now, tz);
    const [checkIns, desk, coach, business] = await Promise.all([
      can(PERMISSIONS.ACCESS_READ) ? this.checkIns(organizationId, tz, now, today) : null,
      can(PERMISSIONS.FINANCE_WRITE) && can(PERMISSIONS.MEMBERS_READ) ? this.desk(organizationId, tz, now, today) : null,
      can(PERMISSIONS.WORKOUTS_READ) && can(PERMISSIONS.ASSESSMENTS_READ) ? this.coach(organizationId, tz, now, today) : null,
      can(PERMISSIONS.FINANCE_READ) ? this.business(organizationId, tz, now, today) : null,
    ]);
    return { today, timezone: tz, checkIns, desk, coach, business };
  }

  private async names(organizationId: string, ids: string[]): Promise<Map<string, MemberRow>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const rows = await this.prisma.member.findMany({ where: { organizationId, id: { in: unique } }, select: MEMBER_SELECT });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Alunos com plano em vigor agora (ou num instante do passado, para comparar). */
  private async liveSubscriptions(organizationId: string) {
    return this.prisma.subscription.findMany({
      where: { organizationId, deletedAt: null, member: { deletedAt: null } },
      select: { memberId: true, status: true, startsAt: true, importedAt: true, endsAt: true, currentPeriodEnd: true, canceledAt: true, autoRenew: true,
        plan: { select: { name: true, planModalities: { select: { modality: { select: { category: true } } } } } } },
    });
  }

  // --- Entradas ------------------------------------------------------------------------------

  private async checkIns(organizationId: string, tz: string, now: Date, today: string): Promise<HomeCheckIns> {
    const monthStart = firstOfMonth(today);
    const weekStart = addDays(today, -7); // inclui o mesmo dia da semana passada
    const from = startOfBusinessDay(monthStart < weekStart ? monthStart : weekStart, tz);
    const [rows, recentRows] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { organizationId, resourceType: 'member', action: { in: CHECK_IN }, createdAt: { gte: from } }, select: { createdAt: true },
      }),
      this.prisma.auditLog.findMany({
        where: { organizationId, resourceType: 'member', action: { in: [...CHECK_IN, 'access.denied'] }, resourceId: { not: null } },
        orderBy: { createdAt: 'desc' }, take: LIST, select: { createdAt: true, action: true, resourceId: true },
      }),
    ]);
    const perDay = new Map<string, number>();
    const byHour = Array.from({ length: 24 }, () => 0);
    const lastWeekDay = addDays(today, -7);
    const cutoff = now.getTime() - 7 * DAY;
    let sameTimeLastWeek = 0;
    for (const { createdAt } of rows) {
      const day = businessDateOf(createdAt, tz);
      perDay.set(day, (perDay.get(day) ?? 0) + 1);
      if (day === today) byHour[businessHourOf(createdAt, tz)]! += 1;
      if (day === lastWeekDay && createdAt.getTime() <= cutoff) sameTimeLastWeek += 1;
    }
    const names = await this.names(organizationId, recentRows.map((r) => r.resourceId!));
    const days = diffDays(monthStart, today) + 1;
    return {
      today: perDay.get(today) ?? 0,
      sameTimeLastWeek,
      byHour,
      recent: recentRows.filter((r) => names.has(r.resourceId!)).map((r) => ({
        member: ref(names.get(r.resourceId!)!), at: r.createdAt.toISOString(),
        allowed: r.action !== 'access.denied', manual: r.action === 'access.manual_override',
      })),
      week: Array.from({ length: 7 }, (_, i) => { const date = addDays(today, i - 6); return { date, count: perDay.get(date) ?? 0 }; }),
      month: Array.from({ length: days }, (_, i) => { const date = addDays(monthStart, i); return { date, count: perDay.get(date) ?? 0 }; }),
    };
  }

  // --- Recepção ------------------------------------------------------------------------------

  private async desk(organizationId: string, tz: string, now: Date, today: string): Promise<HomeDesk> {
    const todayCol = new Date(`${today}T00:00:00.000Z`);
    const [due, overdue, subs, birthdayRows] = await Promise.all([
      this.prisma.charge.findMany({
        where: { organizationId, status: 'OPEN', dueDate: todayCol }, orderBy: { amountCents: 'desc' },
        select: { id: true, description: true, amountCents: true, member: { select: MEMBER_SELECT } },
      }),
      this.prisma.charge.findMany({
        where: { organizationId, status: 'OPEN', dueDate: { lt: todayCol } }, orderBy: { dueDate: 'asc' },
        select: { amountCents: true, dueDate: true, member: { select: MEMBER_SELECT } },
      }),
      this.liveSubscriptions(organizationId),
      // Aniversário: compara mês e dia no banco, sem trazer todos os alunos
      this.prisma.$queryRaw<Array<MemberRow & { birth_date: Date }>>`
        SELECT id, full_name AS "fullName", social_name AS "socialName", avatar_url AS "avatarUrl", birth_date
        FROM members
        WHERE organization_id = ${organizationId} AND deleted_at IS NULL AND status <> 'LEAD' AND birth_date IS NOT NULL
          AND to_char(birth_date, 'MM-DD') = ${today.slice(5)}
        ORDER BY full_name LIMIT 20`,
    ]);

    const owing = new Map<string, { member: MemberRow; count: number; cents: number; oldest: string }>();
    for (const c of overdue) {
      const cur = owing.get(c.member.id) ?? { member: c.member, count: 0, cents: 0, oldest: dateColumnToBusinessDate(c.dueDate) };
      cur.count += 1; cur.cents += c.amountCents;
      owing.set(c.member.id, cur);
    }

    const horizon = now.getTime() + 7 * DAY;
    const liveByMember = new Map<string, number>();
    for (const s of subs) {
      if (!LIVE_STATUSES.includes(s.status as never)) continue;
      const end = s.currentPeriodEnd ?? s.endsAt;
      liveByMember.set(s.memberId, Math.max(liveByMember.get(s.memberId) ?? 0, end ? end.getTime() : Number.MAX_SAFE_INTEGER));
    }
    const ending = subs.filter((s) => {
      if (!LIVE_STATUSES.includes(s.status as never) || s.autoRenew) return false;
      const end = s.currentPeriodEnd ?? s.endsAt;
      // Só avisa se for o último plano dele (quem já renovou não aparece)
      return end !== null && end.getTime() >= now.getTime() && end.getTime() <= horizon && liveByMember.get(s.memberId) === end.getTime();
    });
    const endNames = await this.names(organizationId, ending.map((s) => s.memberId));

    return {
      dueToday: {
        count: due.length, cents: due.reduce((t, c) => t + c.amountCents, 0),
        items: due.slice(0, LIST).map((c) => ({ chargeId: c.id, member: ref(c.member), description: c.description, cents: c.amountCents })),
      },
      overdue: {
        count: overdue.length, members: owing.size, cents: overdue.reduce((t, c) => t + c.amountCents, 0),
        items: [...owing.values()].slice(0, LIST).map((o) => ({
          member: ref(o.member), count: o.count, cents: o.cents, oldestDueDate: o.oldest, days: Math.max(0, diffDays(o.oldest, today)),
        })),
      },
      expiring: ending
        .map((s) => { const endsOn = businessDateOf((s.currentPeriodEnd ?? s.endsAt)!, tz); return { s, endsOn }; })
        .sort((a, b) => a.endsOn.localeCompare(b.endsOn)).slice(0, LIST)
        .filter(({ s }) => endNames.has(s.memberId))
        .map(({ s, endsOn }) => ({ member: ref(endNames.get(s.memberId)!), planName: s.plan.name, endsOn, daysLeft: Math.max(0, diffDays(today, endsOn)) })),
      birthdays: birthdayRows.map((b) => ({ member: ref(b), age: ageOn(dateColumnToBusinessDate(b.birth_date), today) })),
    };
  }

  // --- Professor -----------------------------------------------------------------------------

  private async coach(organizationId: string, tz: string, now: Date, today: string): Promise<HomeCoach> {
    const rules = await this.rules.resolve(organizationId);
    const enabledModules = (await this.prisma.organizationModule.findMany({ where: { organizationId, enabled: true }, select: { moduleKey: true } }))
      .map((m) => m.moduleKey as string);
    const subs = await this.liveSubscriptions(organizationId);
    const liveSubs = subs.filter((s) => LIVE_STATUSES.includes(s.status as never)
      && (!(s.currentPeriodEnd ?? s.endsAt) || (s.currentPeriodEnd ?? s.endsAt)!.getTime() >= now.getTime()));
    const live = [...new Set(liveSubs.map((s) => s.memberId))];
    // Só cobra ficha de quem tem algum plano em vigor com musculação (CrossFit, pilates etc. seguem a aula)
    const needsSheet = new Set(liveSubs.filter((s) => usesWorkoutSheet(s.plan.planModalities.map((pm) => pm.modality.category))).map((s) => s.memberId));
    const monthStart = firstOfMonth(today);
    const prevMonthStart = `${shiftMonth(monthOf(today), -1)}-01`;
    const weekFrom = startOfBusinessDay(addDays(today, -6), tz);

    const [members, lastCheckIns, lastSessions, lastAssessments, workouts, assessThis, assessPrev, sessions, lastWods] = await Promise.all([
      this.prisma.member.findMany({ where: { organizationId, id: { in: live }, deletedAt: null }, select: { ...MEMBER_SELECT, createdAt: true } }),
      this.prisma.auditLog.groupBy({
        by: ['resourceId'], where: { organizationId, resourceType: 'member', action: { in: CHECK_IN }, resourceId: { in: live } }, _max: { createdAt: true },
      }),
      this.prisma.workoutSession.groupBy({ by: ['memberId'], where: { organizationId, memberId: { in: live } }, _max: { performedAt: true } }),
      this.prisma.physicalAssessment.groupBy({ by: ['memberId'], where: { organizationId, memberId: { in: live } }, _max: { assessedOn: true } }),
      this.prisma.workoutPlan.findMany({
        where: { organizationId, memberId: { in: live }, status: 'ACTIVE', deletedAt: null },
        orderBy: { createdAt: 'desc' }, select: { memberId: true, startsOn: true, createdAt: true },
      }),
      this.prisma.physicalAssessment.count({ where: { organizationId, assessedOn: { gte: new Date(`${monthStart}T00:00:00.000Z`) } } }),
      this.prisma.physicalAssessment.count({
        where: { organizationId, assessedOn: { gte: new Date(`${prevMonthStart}T00:00:00.000Z`), lt: new Date(`${monthStart}T00:00:00.000Z`) } },
      }),
      this.prisma.workoutSession.findMany({ where: { organizationId, performedAt: { gte: weekFrom } }, select: { performedAt: true } }),
      // WOD com resultado também é treino feito (aluno de CrossFit não tem ficha)
      this.prisma.wodResult.findMany({
        where: { organizationId, memberId: { in: live } }, distinct: ['memberId'], orderBy: [{ memberId: 'asc' }, { wod: { date: 'desc' } }],
        select: { memberId: true, wod: { select: { date: true } } },
      }),
    ]);

    const checkInAt = new Map(lastCheckIns.map((r) => [r.resourceId!, r._max.createdAt]));
    const sessionAt = new Map(lastSessions.map((r) => [r.memberId, r._max.performedAt]));
    const assessedOn = new Map(lastAssessments.map((r) => [r.memberId, r._max.assessedOn]));
    const wodOn = new Map(lastWods.map((r) => [r.memberId, dateColumnToBusinessDate(r.wod.date)]));
    const workoutOf = new Map<string, { startsOn: Date | null; createdAt: Date }>();
    for (const w of workouts) if (w.memberId && !workoutOf.has(w.memberId)) workoutOf.set(w.memberId, w);

    const counts = Object.fromEntries(HOME_COACH_CODES.map((c) => [c, 0])) as Record<HomeCoachCode, number>;
    const attention: HomeCoach['attention'] = [];
    const reassessSoon: HomeCoach['reassessSoon'] = [];
    const rank = { critical: 0, warning: 1, info: 2 } as const;
    for (const m of members) {
      const wod = wodOn.get(m.id);
      const visits = [checkInAt.get(m.id), sessionAt.get(m.id)].filter((d): d is Date => Boolean(d)).map((d) => businessDateOf(d, tz))
        .concat(wod ? [wod] : []).sort();
      const assessed = assessedOn.get(m.id);
      const lastAssessmentOn = assessed ? dateColumnToBusinessDate(assessed) : null;
      const w = workoutOf.get(m.id);
      const alerts = alertsForModules(memberFollowUpAlerts({
        today, memberSince: businessDateOf(m.createdAt, tz), hasLivePlan: true, needsWorkout: needsSheet.has(m.id), lastAssessmentOn,
        lastVisitOn: visits[visits.length - 1] ?? null,
        activeWorkout: w ? { startsOn: w.startsOn ? dateColumnToBusinessDate(w.startsOn) : null, createdOn: businessDateOf(w.createdAt, tz) } : null,
        overdue: { count: 0, amountCents: 0 }, lateGoals: 0,
      }, rules), enabledModules).filter((a): a is typeof a & { code: HomeCoachCode } => (HOME_COACH_CODES as readonly string[]).includes(a.code));
      for (const a of alerts) counts[a.code] += 1;
      if (alerts.length) attention.push({ member: ref(m), alerts: alerts.map((a) => ({ code: a.code, tone: a.tone, ...(a.days !== undefined ? { days: a.days } : {}) })) });
      if (lastAssessmentOn && enabledModules.includes('assessments')) {
        const dueOn = addDays(lastAssessmentOn, rules.reassessmentIntervalDays);
        if (dueOn > today && dueOn <= addDays(today, 7)) reassessSoon.push({ member: ref(m), dueOn });
      }
    }
    const worst = (a: HomeCoach['attention'][number]) => Math.min(...a.alerts.map((x) => rank[x.tone]));
    const longest = (a: HomeCoach['attention'][number]) => Math.max(0, ...a.alerts.map((x) => x.days ?? 0));
    attention.sort((a, b) => worst(a) - worst(b) || b.alerts.length - a.alerts.length || longest(b) - longest(a) || a.member.name.localeCompare(b.member.name));

    const perDay = new Map<string, number>();
    for (const s of sessions) { const d = businessDateOf(s.performedAt, tz); perDay.set(d, (perDay.get(d) ?? 0) + 1); }
    return {
      activeMembers: members.length,
      counts,
      attention: attention.slice(0, 40),
      attentionTotal: attention.length,
      assessmentsThisMonth: assessThis,
      assessmentsPrevMonth: assessPrev,
      sessionsWeek: Array.from({ length: 7 }, (_, i) => { const date = addDays(today, i - 6); return { date, count: perDay.get(date) ?? 0 }; }),
      reassessSoon: reassessSoon.sort((a, b) => a.dueOn.localeCompare(b.dueOn)).slice(0, LIST),
    };
  }

  // --- Dono e gestor -------------------------------------------------------------------------

  private async business(organizationId: string, tz: string, now: Date, today: string): Promise<HomeBusiness> {
    const month = monthOf(today);
    const months = Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5));
    const from = startOfBusinessDay(`${months[0]}-01`, tz);
    const dayOfMonth = Number(today.slice(8));
    const prevMonth = shiftMonth(month, -1);
    // Mesmo período do mês passado (até o mesmo dia, limitado ao fim daquele mês)
    const sameDay = addDays(`${prevMonth}-01`, dayOfMonth - 1);
    const prevLastDay = addDays(`${month}-01`, -1);
    const prevCutDate = sameDay < prevLastDay ? sameDay : prevLastDay;
    const todayCol = new Date(`${today}T00:00:00.000Z`);

    const [subs, received, refunded, overdue, checkIns] = await Promise.all([
      this.liveSubscriptions(organizationId),
      this.prisma.payment.findMany({ where: { organizationId, receivedAt: { gte: from } }, select: { amountCents: true, receivedAt: true } }),
      this.prisma.payment.findMany({ where: { organizationId, refundedAt: { gte: from } }, select: { amountCents: true, refundedAt: true } }),
      this.prisma.charge.findMany({ where: { organizationId, status: 'OPEN', dueDate: { lt: todayCol } }, select: { amountCents: true, memberId: true } }),
      this.prisma.auditLog.groupBy({
        by: ['resourceId'], where: { organizationId, resourceType: 'member', action: { in: CHECK_IN }, createdAt: { gte: new Date(now.getTime() - 30 * DAY) } },
      }),
    ]);

    const liveAt = (t: number) => new Set(subs.filter((s) => {
      if (s.startsAt.getTime() > t) return false;
      if (s.canceledAt && s.canceledAt.getTime() <= t) return false;
      const end = s.currentPeriodEnd ?? s.endsAt;
      const liveToday = LIVE_STATUSES.includes(s.status as never);
      if (t === now.getTime()) return liveToday && (!end || end.getTime() >= t);
      // No passado: quem ainda está em vigor hoje estava em vigor (a renovação empurra o fim para frente);
      // quem já saiu, valia até o fim do último período.
      return liveToday || !end || end.getTime() >= t;
    }).map((s) => s.memberId));
    const activeNow = liveAt(now.getTime());
    const active30 = liveAt(now.getTime() - 30 * DAY);

    // Aluno novo = primeiro plano da vida começou no período
    const firstStart = new Map<string, string>();
    for (const s of subs) {
      // Quem veio por planilha já era aluno: não é novo em mês nenhum
      const d = s.importedAt ? '0001-01-01' : businessDateOf(s.startsAt, tz);
      const cur = firstStart.get(s.memberId);
      if (!cur || d < cur) firstStart.set(s.memberId, d);
    }
    const starts = [...firstStart.values()];
    const cancels = subs.filter((s) => s.canceledAt).map((s) => businessDateOf(s.canceledAt!, tz));
    const inMonth = (d: string, m: string, until?: string) => monthOf(d) === m && (!until || d <= until);

    const net = new Map(months.map((m) => [m, 0]));
    let toDate = 0; let prevToDate = 0;
    const add = (at: Date, cents: number) => {
      const d = businessDateOf(at, tz);
      const m = monthOf(d);
      if (net.has(m)) net.set(m, net.get(m)! + cents);
      if (m === month) toDate += cents;
      if (m === prevMonth && d <= prevCutDate) prevToDate += cents;
    };
    for (const p of received) add(p.receivedAt, p.amountCents);
    for (const p of refunded) add(p.refundedAt!, -p.amountCents);

    const engaged = checkIns.filter((c) => c.resourceId && activeNow.has(c.resourceId)).length;
    const mix = new Map<string, number>();
    const counted = new Set<string>();
    for (const s of subs) {
      const end = s.currentPeriodEnd ?? s.endsAt;
      if (!LIVE_STATUSES.includes(s.status as never) || (end && end.getTime() < now.getTime()) || counted.has(s.memberId)) continue;
      counted.add(s.memberId);
      mix.set(s.plan.name, (mix.get(s.plan.name) ?? 0) + 1);
    }

    return {
      activeMembers: activeNow.size,
      activeMembers30dAgo: active30.size,
      newThisMonth: starts.filter((d) => inMonth(d, month)).length,
      newPrevMonth: starts.filter((d) => inMonth(d, prevMonth, prevCutDate)).length,
      cancellationsThisMonth: cancels.filter((d) => inMonth(d, month)).length,
      cancellationsPrevMonth: cancels.filter((d) => inMonth(d, prevMonth, prevCutDate)).length,
      engagedPercent: activeNow.size ? Math.round((engaged / activeNow.size) * 100) : 0,
      revenueMonths: months.map((m) => ({ month: m, cents: net.get(m)! })),
      revenueToDateCents: toDate,
      revenuePrevToDateCents: prevToDate,
      overdueCents: overdue.reduce((t, c) => t + c.amountCents, 0),
      overdueMembers: new Set(overdue.map((c) => c.memberId)).size,
      planMix: [...mix.entries()].map(([planName, n]) => ({ planName, count: n })).sort((a, b) => b.count - a.count),
    };
  }
}
