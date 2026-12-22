import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  buildPixCode, chargeDisplayStatus, daysBetween, MannequinLookSchema, mannequinEntry, MEMBER_INVITE_TTL_DAYS, MEMBER_WOD_RESULT_WINDOW_DAYS, MemberAccountSchema, MemberActivateSchema, MemberAppProgressSchema, MemberTodaySchema, MemberWodSchema,
  SaveWodResultSchema, shortName,
  type Assessment, type CheckinCode, type MannequinLook, type MemberAccount, type MemberAppAccess, type MemberBookClassInput,
  type MemberChangePasswordInput, type MemberCharge, type MemberCheckInStatus, type MemberClassesResponse, type MemberExerciseHistory,
  type MemberAppInviteResponse, type MemberAppProgress, type MemberInviteInfo, type MemberLoginInput, type MemberProfile,
  type MemberToday, type MemberWod, type ResolvedCheckinCode, type WodListResponse, type WorkoutSession,
  type WorkoutSessionListResponse,
} from '@shapeiro/contracts';
import type { z } from 'zod';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedMember, AuthenticatedUser } from '../../common/types/request-context';
import { addDays, businessDateOf, dateColumnToBusinessDate, startOfBusinessDay } from '../../common/utils/business-time';
import { PrismaService } from '../../prisma/prisma.service';
import { AssessmentsService } from '../assessments/assessments.service';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from '../auth/password.service';
import { TokenService } from '../auth/token.service';
import { BusinessRulesService } from '../business-rules/business-rules.service';
import { CertificatesService } from '../certificates/certificates.service';
import { ContractsService } from '../contracts/contracts.service';
import { CrossfitService } from '../crossfit/crossfit.service';
import { ExercisesService } from '../exercises/exercises.service';
import { FinanceService } from '../finance/finance.service';
import { parseLook, type MutationMeta } from '../members/members.service';
import { mondayOf } from '../progress/progress-math';
import { ProgressService } from '../progress/progress.service';
import { ScheduleService } from '../schedule/schedule.service';
import { WorkoutsService } from '../workouts/workouts.service';
import { CheckinCodeService } from './checkin-code.service';

type LogSession = Parameters<WorkoutsService['logSession']>[2];
type SaveResultBody = Omit<z.input<typeof SaveWodResultSchema>, 'memberId'>;

export interface IssuedMemberSession {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  profile: MemberProfile;
}

const inviteHash = (token: string) => createHash('sha256').update(token).digest('hex');
const unauthorized = (message = 'E-mail ou senha incorretos.') =>
  new ApiException(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', message);
const inviteInvalid = () =>
  new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Este link de acesso não vale mais. Peça um novo na recepção.');

/** Aviso no início do app: mensalidade vencida ou vencendo nestes dias. */
const DUE_SOON_DAYS = 3;
/** Quem entrou às 23h e termina o treino depois da meia-noite continua com a entrada valendo. */
const CHECK_IN_CARRY_MS = 4 * 3_600_000;
/** Mensalidades pagas que a conta mostra (as mais recentes). */
const PAID_HISTORY = 12;
/** Avaliações que o manequim do app mostra (as mais recentes). */
const MANNEQUIN_HISTORY = 24;

@Injectable()
export class MemberAppService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly checkinCodes: CheckinCodeService,
    private readonly workouts: WorkoutsService,
    private readonly progressService: ProgressService,
    private readonly assessments: AssessmentsService,
    private readonly crossfit: CrossfitService,
    private readonly exercises: ExercisesService,
    private readonly schedule: ScheduleService,
    private readonly finance: FinanceService,
    private readonly rules: BusinessRulesService,
    private readonly contracts: ContractsService,
    private readonly certificates: CertificatesService,
  ) {}

  // --- Equipe: liberar e revogar o acesso ------------------------------------------------------

  private async assertMember(organizationId: string, memberId: string) {
    const member = await this.prisma.member.findFirst({
      where: { organizationId, id: memberId, deletedAt: null }, select: { id: true, fullName: true, email: true },
    });
    if (!member) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Aluno não encontrado.');
    return member;
  }

  async access(organizationId: string, memberId: string): Promise<MemberAppAccess> {
    await this.assertMember(organizationId, memberId);
    const [account, invite] = await Promise.all([
      this.prisma.memberAppAccount.findFirst({ where: { organizationId, memberId }, select: { email: true, lastLoginAt: true } }),
      this.prisma.memberAppInvite.findFirst({
        where: { organizationId, memberId, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' },
        select: { expiresAt: true },
      }),
    ]);
    return {
      status: account ? 'ACTIVE' : invite ? 'INVITED' : 'NONE',
      email: account?.email ?? null,
      lastLoginAt: account?.lastLoginAt?.toISOString() ?? null,
      inviteExpiresAt: invite?.expiresAt.toISOString() ?? null,
    };
  }

  /** Novo link de ativação (o anterior deixa de valer). Com conta ativa, serve para trocar e-mail/senha. */
  async invite(organizationId: string, user: AuthenticatedUser, memberId: string, meta: MutationMeta): Promise<MemberAppInviteResponse> {
    await this.assertMember(organizationId, memberId);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + MEMBER_INVITE_TTL_DAYS * 86_400_000);
    await this.prisma.$transaction([
      this.prisma.memberAppInvite.deleteMany({ where: { organizationId, memberId, usedAt: null } }),
      this.prisma.memberAppInvite.create({
        data: { organizationId, memberId, tokenHash: inviteHash(token), expiresAt, createdByUserId: user.userId },
      }),
    ]);
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'member_app.invited', resourceType: 'member',
      resourceId: memberId, metadata: { expiresAt: expiresAt.toISOString() }, ...meta });
    return { token, expiresAt: expiresAt.toISOString(), access: await this.access(organizationId, memberId) };
  }

  /** Tira o acesso: apaga a conta (derruba as sessões) e os convites em aberto. */
  async revoke(organizationId: string, user: AuthenticatedUser, memberId: string, meta: MutationMeta): Promise<MemberAppAccess> {
    await this.assertMember(organizationId, memberId);
    await this.prisma.$transaction([
      this.prisma.memberAppAccount.deleteMany({ where: { organizationId, memberId } }),
      this.prisma.memberAppInvite.deleteMany({ where: { organizationId, memberId, usedAt: null } }),
    ]);
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'member_app.revoked', resourceType: 'member',
      resourceId: memberId, ...meta });
    return this.access(organizationId, memberId);
  }

  /** Recepção: QR do app → aluno (desta academia, código no prazo). */
  async resolveCheckinCode(organizationId: string, code: string): Promise<ResolvedCheckinCode> {
    const memberId = this.checkinCodes.verify(organizationId, code);
    const member = memberId
      ? await this.prisma.member.findFirst({
        where: { organizationId, id: memberId, deletedAt: null }, select: { id: true, fullName: true, socialName: true },
      })
      : null;
    if (!member) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'QR inválido ou vencido. Peça para o aluno abrir o código de novo.',
        [{ field: 'code', code: 'invalid_checkin_code', message: 'QR inválido ou vencido.' }]);
    }
    return { memberId: member.id, fullName: member.fullName, socialName: member.socialName };
  }

  // --- Aluno: ativação, login e sessão ---------------------------------------------------------

  private async validInvite(token: string) {
    const invite = await this.prisma.memberAppInvite.findUnique({
      where: { tokenHash: inviteHash(token) },
      include: {
        member: { select: { id: true, fullName: true, socialName: true, email: true, deletedAt: true } },
        organization: { select: { name: true, brandName: true, status: true, deletedAt: true } },
      },
    });
    if (!invite || invite.usedAt || invite.expiresAt <= new Date() || invite.member.deletedAt
      || invite.organization.status !== 'ACTIVE' || invite.organization.deletedAt) throw inviteInvalid();
    return invite;
  }

  async inviteInfo(token: string): Promise<MemberInviteInfo> {
    const invite = await this.validInvite(token);
    await this.assertPortalOn(invite.organizationId);
    const name = invite.member.socialName || invite.member.fullName;
    return {
      firstName: name.trim().split(/\s+/)[0] ?? name,
      academyName: invite.organization.brandName || invite.organization.name,
      suggestedEmail: invite.member.email?.toLowerCase() ?? null,
      expiresAt: invite.expiresAt.toISOString(),
    };
  }

  async activate(input: z.output<typeof MemberActivateSchema>, meta: MutationMeta): Promise<IssuedMemberSession> {
    const invite = await this.validInvite(input.token);
    const { organizationId, memberId } = invite;
    const taken = await this.prisma.memberAppAccount.findUnique({ where: { email: input.email }, select: { memberId: true } });
    if (taken && taken.memberId !== memberId) {
      throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Este e-mail já está em uso no app. Use outro.',
        [{ field: 'email', code: 'taken', message: 'Este e-mail já está em uso no app.' }]);
    }
    const passwordHash = await this.passwords.hash(input.password);
    const account = await this.prisma.$transaction(async (tx) => {
      // Uso único: só um pedido consegue marcar o convite (corrida entre dois cliques).
      const used = await tx.memberAppInvite.updateMany({ where: { id: invite.id, usedAt: null }, data: { usedAt: new Date() } });
      if (!used.count) throw inviteInvalid();
      const existing = await tx.memberAppAccount.findFirst({ where: { organizationId, memberId }, select: { id: true } });
      if (existing) {
        // Reativação: troca e-mail e senha e derruba as sessões antigas.
        await tx.memberAppSession.updateMany({ where: { accountId: existing.id, revokedAt: null }, data: { revokedAt: new Date() } });
        return tx.memberAppAccount.update({ where: { id: existing.id }, data: { email: input.email, passwordHash, lastLoginAt: new Date() } });
      }
      return tx.memberAppAccount.create({ data: { organizationId, memberId, email: input.email, passwordHash, lastLoginAt: new Date() } });
    });
    await this.audit.record({ organizationId, actorUserId: null, action: 'member_app.activated', resourceType: 'member',
      resourceId: memberId, ...meta });
    return this.issueSession(account, meta);
  }

  async login(input: MemberLoginInput, meta: MutationMeta): Promise<IssuedMemberSession> {
    const email = input.email.trim().toLowerCase();
    const account = await this.prisma.memberAppAccount.findUnique({
      where: { email },
      include: { member: { select: { deletedAt: true } }, organization: { select: { status: true, deletedAt: true } } },
    });
    if (!account) {
      await this.passwords.verifyDummy(input.password); // mesmo tempo de resposta com ou sem conta
      throw unauthorized();
    }
    const ok = await this.passwords.verify(input.password, account.passwordHash);
    if (!ok || account.member.deletedAt || account.organization.status !== 'ACTIVE' || account.organization.deletedAt) throw unauthorized();
    await this.prisma.memberAppAccount.update({ where: { id: account.id }, data: { lastLoginAt: new Date() } });
    return this.issueSession(account, meta);
  }

  private async issueSession(account: { id: string; organizationId: string; memberId: string }, meta: MutationMeta,
    familyId: string = randomUUID()): Promise<IssuedMemberSession> {
    await this.assertPortalOn(account.organizationId);
    const refresh = this.tokens.generateRefreshToken();
    await this.prisma.memberAppSession.create({
      data: { accountId: account.id, familyId, tokenHash: refresh.tokenHash, expiresAt: refresh.expiresAt,
        userAgent: meta.userAgent?.slice(0, 300) ?? null, ipAddress: meta.ipAddress ?? null },
    });
    const access = await this.tokens.signMemberAccessToken({ sub: account.id, mid: account.memberId, orgId: account.organizationId, sid: familyId });
    return {
      accessToken: access.token, accessTokenExpiresAt: access.expiresAt.toISOString(), refreshToken: refresh.rawToken,
      profile: await this.profile({ accountId: account.id, memberId: account.memberId, organizationId: account.organizationId, sessionFamilyId: familyId }),
    };
  }

  /**
   * Renova a sessão trocando o refresh token. Token já trocado ou revogado sendo usado de novo é
   * sinal de roubo: derruba a família inteira (o aluno precisa entrar de novo).
   */
  async refresh(rawToken: string, meta: MutationMeta): Promise<IssuedMemberSession> {
    const session = await this.prisma.memberAppSession.findUnique({
      where: { tokenHash: this.tokens.hashRefreshToken(rawToken) },
      include: { account: { include: { member: { select: { deletedAt: true } }, organization: { select: { status: true, deletedAt: true } } } } },
    });
    if (!session) throw unauthorized('Sessão encerrada. Entre de novo.');
    const now = new Date();
    if (session.rotatedAt || session.revokedAt) {
      await this.revokeFamily(session.accountId, session.familyId);
      if (session.rotatedAt && !session.revokedAt) {
        await this.audit.record({ organizationId: session.account.organizationId, actorUserId: null, action: 'member_app.refresh_reuse_detected',
          resourceType: 'member', resourceId: session.account.memberId, metadata: { familyId: session.familyId }, ...meta });
      }
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'TOKEN_REVOKED', 'Sessão encerrada por segurança. Entre de novo.');
    }
    const { account } = session;
    if (session.expiresAt <= now || account.member.deletedAt || account.organization.status !== 'ACTIVE' || account.organization.deletedAt) {
      throw unauthorized('Sessão encerrada. Entre de novo.');
    }
    const rotated = await this.prisma.memberAppSession.updateMany({ where: { id: session.id, rotatedAt: null, revokedAt: null }, data: { rotatedAt: now } });
    if (!rotated.count) {
      await this.revokeFamily(session.accountId, session.familyId);
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'TOKEN_REVOKED', 'Sessão encerrada por segurança. Entre de novo.');
    }
    return this.issueSession(account, meta, session.familyId);
  }

  private async revokeFamily(accountId: string, familyId: string): Promise<void> {
    await this.prisma.memberAppSession.updateMany({ where: { accountId, familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async logout(rawToken: string | null, member?: AuthenticatedMember): Promise<void> {
    if (member) await this.revokeFamily(member.accountId, member.sessionFamilyId);
    if (!rawToken) return;
    const session = await this.prisma.memberAppSession.findUnique({
      where: { tokenHash: this.tokens.hashRefreshToken(rawToken) }, select: { accountId: true, familyId: true },
    });
    if (session) await this.revokeFamily(session.accountId, session.familyId);
  }

  // --- Aluno: telas ----------------------------------------------------------------------------

  /** Módulos ligados da academia (ADR-024): o app do aluno mostra só o que o dono deixou ligado. */
  private async modulesOn(organizationId: string): Promise<Set<string>> {
    const rows = await this.prisma.organizationModule.findMany({ where: { organizationId, enabled: true }, select: { moduleKey: true } });
    return new Set(rows.map((r) => r.moduleKey));
  }

  /** App do aluno desligado pelo dono: ninguém entra, ativa nem renova a sessão. */
  private async assertPortalOn(organizationId: string): Promise<void> {
    if (!(await this.modulesOn(organizationId)).has('portals')) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'MODULE_DISABLED', 'O app do aluno está desligado nesta academia. Fale com a recepção.');
    }
  }

  async profile(m: AuthenticatedMember): Promise<MemberProfile> {
    const [member, org, account, on, unit] = await Promise.all([
      this.prisma.member.findFirst({ where: { organizationId: m.organizationId, id: m.memberId }, select: { fullName: true, socialName: true } }),
      this.prisma.organization.findUnique({ where: { id: m.organizationId }, select: { name: true, brandName: true, timezone: true, primaryColor: true } }),
      this.prisma.memberAppAccount.findUnique({ where: { id: m.accountId }, select: { email: true } }),
      this.modulesOn(m.organizationId),
      this.prisma.unit.findFirst({
        where: { organizationId: m.organizationId, deletedAt: null, isActive: true }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        select: { phone: true, instagram: true, openingHours: true, addressLine1: true, neighborhood: true, city: true, state: true },
      }),
    ]);
    const name = member?.socialName || member?.fullName || '';
    const address = unit ? [unit.addressLine1, unit.neighborhood, [unit.city, unit.state].filter(Boolean).join('/')].filter(Boolean).join(' · ') : '';
    return {
      memberId: m.memberId,
      firstName: name.trim().split(/\s+/)[0] ?? name,
      fullName: name,
      email: account?.email ?? '',
      academy: {
        name: org?.brandName || org?.name || '', timezone: org?.timezone ?? 'America/Sao_Paulo', primaryColor: org?.primaryColor ?? null,
        phone: unit?.phone ?? null, address: address || null, instagram: unit?.instagram ?? null, openingHours: unit?.openingHours ?? null,
      },
      crossfitEnabled: on.has('crossfit'),
      workoutsEnabled: on.has('workouts'),
      assessmentsEnabled: on.has('assessments'),
      scheduleEnabled: on.has('schedule'),
    };
  }

  private async timezone(organizationId: string): Promise<string> {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    return org?.timezone ?? 'America/Sao_Paulo';
  }

  async today(m: AuthenticatedMember): Promise<MemberToday> {
    const { organizationId, memberId } = m;
    const tz = await this.timezone(organizationId);
    const today = businessDateOf(new Date(), tz);
    const on = await this.modulesOn(organizationId);
    const crossfitEnabled = on.has('crossfit');
    const [planRow, recent, profile] = await Promise.all([
      on.has('workouts') ? this.prisma.workoutPlan.findFirst({
        where: { organizationId, memberId, status: 'ACTIVE', deletedAt: null }, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], select: { id: true },
      }) : Promise.resolve(null),
      this.workouts.listSessions(organizationId, memberId, 10),
      this.prisma.memberTrainingProfile.findFirst({ where: { organizationId, memberId }, select: { weeklyTarget: true } }),
    ]);
    const plan = planRow ? await this.workouts.get(organizationId, planRow.id) : null;
    let suggestedDayId: string | null = plan?.days[0]?.id ?? null;
    if (plan) {
      const last = recent.items.find((s) => s.planId === plan.id && s.dayId);
      const index = last ? plan.days.findIndex((d) => d.id === last.dayId) : -1;
      if (index >= 0 && plan.days.length) suggestedDayId = plan.days[(index + 1) % plan.days.length]!.id;
    }
    const monday = mondayOf(today);
    const weekDates = recent.items.map((s) => businessDateOf(new Date(s.performedAt), tz)).filter((date) => date >= monday);

    let wods: MemberToday['wods'] = [];
    if (crossfitEnabled) {
      const list = await this.crossfit.list(organizationId, today, today);
      const mine = await this.prisma.wodResult.findMany({
        where: { organizationId, memberId, wodId: { in: list.items.map((w) => w.id) } }, select: { wodId: true },
      });
      const scores = new Map<string, string | null>();
      for (const r of mine) {
        const detail = await this.crossfit.get(organizationId, r.wodId);
        scores.set(r.wodId, detail.results.find((x) => x.memberId === memberId)?.score ?? null);
      }
      wods = list.items.map((w) => ({ ...w, myScore: scores.get(w.id) ?? null }));
    }
    const exercises = plan ? await this.exercises.many(organizationId, plan.days.flatMap((d) => d.items.map((i) => i.exercise.id))) : [];
    const [history, classes, open, checkIn, contractPending, certificateNotice] = await Promise.all([
      this.exerciseHistory(organizationId, memberId, exercises.map((e) => e.id)),
      on.has('schedule') ? this.schedule.memberClasses(organizationId, memberId) : Promise.resolve(null),
      this.openCharges(organizationId, memberId),
      this.checkInStatus(m),
      this.contracts.pendingFor(organizationId, memberId),
      this.certificates.noticeFor(organizationId, memberId),
    ]);
    // Com algo vencido, o aviso fala só do vencido; senão, do que está para vencer
    const overdue = open.items.filter((c) => c.displayStatus === 'OVERDUE');
    const due = overdue.length ? overdue : open.items.filter((c) => c.dueDate <= addDays(open.today, DUE_SOON_DAYS));
    return MemberTodaySchema.parse({
      history, checkIn, contractPending, certificateNotice,
      nextClass: classes?.classes.find((c) => c.canCancel && !c.canceled) ?? null,
      dueCharge: due.length
        ? { count: due.length, totalCents: due.reduce((sum, c) => sum + c.amountCents, 0), dueDate: due[0]!.dueDate, overdue: overdue.length > 0 }
        : null,
      trainedDates: [...new Set(weekDates)].sort(), sessionsThisWeek: weekDates.length,
      today, plan, exercises, suggestedDayId, lastSession: recent.items[0] ?? null, weeklyTarget: profile?.weeklyTarget ?? null, wods,
    });
  }

  /** Última vez e maior carga de cada exercício da ficha, para o aluno saber de onde continuar. */
  private async exerciseHistory(organizationId: string, memberId: string, exerciseIds: string[]): Promise<MemberExerciseHistory[]> {
    if (!exerciseIds.length) return [];
    const where = { organizationId, exerciseId: { in: exerciseIds }, session: { memberId } };
    const [sets, best] = await Promise.all([
      this.prisma.workoutSetLog.findMany({
        where, orderBy: [{ session: { performedAt: 'desc' } }, { sessionId: 'desc' }, { setNumber: 'asc' }], take: 600,
        select: { exerciseId: true, sessionId: true, setNumber: true, reps: true, loadGrams: true, session: { select: { performedAt: true } } },
      }),
      this.prisma.workoutSetLog.groupBy({ by: ['exerciseId'], where, _max: { loadGrams: true } }),
    ]);
    const kg = (grams: number | null | undefined) => (grams === null || grams === undefined ? null : grams / 1000);
    const bestOf = new Map(best.map((b) => [b.exerciseId, kg(b._max.loadGrams)]));
    return exerciseIds.flatMap((exerciseId) => {
      const last = sets.find((s) => s.exerciseId === exerciseId);
      if (!last) return [];
      return [{
        exerciseId, lastPerformedAt: last.session.performedAt.toISOString(), bestLoadKg: bestOf.get(exerciseId) ?? null,
        lastSets: sets.filter((s) => s.exerciseId === exerciseId && s.sessionId === last.sessionId)
          .map((s) => ({ setNumber: s.setNumber, reps: s.reps, loadKg: kg(s.loadGrams) })),
      }];
    });
  }

  // --- Aluno: aulas ------------------------------------------------------------------------------

  classes(m: AuthenticatedMember): Promise<MemberClassesResponse> {
    return this.schedule.memberClasses(m.organizationId, m.memberId);
  }

  /** Reserva para o dono do token e devolve só a visão dele (sem a lista de quem mais vai). */
  async bookClass(m: AuthenticatedMember, input: MemberBookClassInput, meta: MutationMeta): Promise<MemberClassesResponse> {
    await this.schedule.book(m.organizationId, null, { ...input, memberId: m.memberId }, meta);
    return this.classes(m);
  }

  async cancelClass(m: AuthenticatedMember, bookingId: string, meta: MutationMeta): Promise<MemberClassesResponse> {
    await this.schedule.cancelBooking(m.organizationId, null, bookingId, meta, m.memberId);
    return this.classes(m);
  }

  // --- Aluno: conta ------------------------------------------------------------------------------

  private async openCharges(organizationId: string, memberId: string): Promise<{ today: string; tz: string; pixReceiverName: string | null; items: MemberCharge[] }> {
    const { today, tz } = await this.finance.context(organizationId, null);
    await this.finance.syncRenewals(organizationId, [memberId]); // a mensalidade seguinte nasce perto do vencimento
    const [rows, org] = await Promise.all([
      this.prisma.charge.findMany({ where: { organizationId, memberId, status: 'OPEN' }, orderBy: [{ dueDate: 'asc' }, { id: 'asc' }] }),
      this.prisma.organization.findUnique({ where: { id: organizationId }, select: { pixKey: true, pixReceiverName: true, pixCity: true } }),
    ]);
    const pix = org?.pixKey && org.pixReceiverName && org.pixCity ? { key: org.pixKey, receiverName: org.pixReceiverName, city: org.pixCity } : null;
    return { today, tz, pixReceiverName: pix?.receiverName ?? null, items: rows.map((row) => {
      const dueDate = dateColumnToBusinessDate(row.dueDate);
      const displayStatus = chargeDisplayStatus('OPEN', dueDate, today);
      return { id: row.id, kind: row.kind, description: row.description, amountCents: row.amountCents, dueDate, displayStatus,
        daysLate: displayStatus === 'OVERDUE' ? daysBetween(dueDate, today) : 0, paidAt: null, method: null,
        pixCode: pix ? buildPixCode({ ...pix, amountCents: row.amountCents, reference: row.id }) : null, pixNoticeAt: row.pixNoticeAt?.toISOString() ?? null };
    }) };
  }

  async account(m: AuthenticatedMember): Promise<MemberAccount> {
    const { organizationId, memberId } = m;
    const { today, tz, pixReceiverName, items: open } = await this.openCharges(organizationId, memberId);
    const [member, account, subs, paid] = await Promise.all([
      this.prisma.member.findFirst({ where: { organizationId, id: memberId }, select: { phone: true } }),
      this.prisma.memberAppAccount.findUnique({ where: { id: m.accountId }, select: { email: true } }),
      this.prisma.subscription.findMany({
        where: { organizationId, memberId, deletedAt: null, status: { in: ['PENDING', 'ACTIVE', 'PAST_DUE', 'FROZEN'] } },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        include: { plan: { select: { name: true, planModalities: { select: { modality: { select: { name: true } } } } } } },
      }),
      this.prisma.charge.findMany({
        where: { organizationId, memberId, status: 'PAID' }, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }], take: PAID_HISTORY,
        include: { payments: { where: { refundedAt: null }, orderBy: { receivedAt: 'desc' }, take: 1, select: { method: true } } },
      }),
    ]);
    const plans = subs.map((s) => {
      const startsOn = businessDateOf(s.startsAt, tz);
      const validUntil = s.currentPeriodEnd ? businessDateOf(s.currentPeriodEnd, tz) : null;
      const situation = s.status === 'FROZEN' ? 'FROZEN' as const
        : startsOn > today ? 'NOT_STARTED' as const
        : open.some((c) => c.displayStatus === 'OVERDUE') ? 'OVERDUE' as const
        : validUntil && validUntil < today ? 'EXPIRED' as const : 'OK' as const;
      return { name: s.plan.name, priceCents: s.finalPriceCents, situation, startsOn, validUntil, autoRenew: s.autoRenew,
        modalities: s.plan.planModalities.map((p) => p.modality.name).sort((a, b) => a.localeCompare(b, 'pt-BR')) };
    });
    // O plano que vale hoje; na falta dele, o que ainda vai começar e, por último, o vencido
    const plan = plans.find((p) => !['EXPIRED', 'NOT_STARTED'].includes(p.situation)) ?? plans.find((p) => p.situation === 'NOT_STARTED') ?? plans.at(-1) ?? null;
    return MemberAccountSchema.parse({
      today, email: account?.email ?? '', phone: member?.phone ?? null, plan, open, pixReceiverName,
      paid: paid.map((row) => ({
        id: row.id, kind: row.kind, description: row.description, amountCents: row.amountCents, dueDate: dateColumnToBusinessDate(row.dueDate),
        displayStatus: 'PAID', daysLate: 0, paidAt: row.paidAt?.toISOString() ?? null, method: row.payments[0]?.method ?? null, pixCode: null, pixNoticeAt: null,
      })),
    });
  }

  /**
   * "Já paguei": só avisa a recepção, que confere no extrato. Não dá baixa nem libera a entrada.
   * Tocar de novo não muda a hora do primeiro aviso.
   */
  async pixNotice(m: AuthenticatedMember, chargeId: string, meta: MutationMeta): Promise<MemberAccount> {
    const { organizationId, memberId } = m;
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { pixKey: true } });
    if (!org?.pixKey) throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'O pagamento por Pix está desligado nesta academia. Fale com a recepção.');
    const charge = await this.prisma.charge.findFirst({ where: { organizationId, memberId, id: chargeId }, select: { status: true, amountCents: true } });
    if (!charge) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Cobrança não encontrada.');
    const marked = await this.prisma.charge.updateMany({ where: { organizationId, memberId, id: chargeId, status: 'OPEN', pixNoticeAt: null }, data: { pixNoticeAt: new Date() } });
    if (marked.count) {
      await this.audit.record({ organizationId, actorUserId: null, action: 'finance.pix_notice', resourceType: 'charge', resourceId: chargeId,
        metadata: { memberId, amountCents: charge.amountCents }, ...meta });
    }
    return this.account(m);
  }

  /** Troca a senha e encerra a sessão dos outros aparelhos. */
  async changePassword(m: AuthenticatedMember, input: MemberChangePasswordInput, meta: MutationMeta): Promise<void> {
    const account = await this.prisma.memberAppAccount.findUnique({ where: { id: m.accountId }, select: { passwordHash: true } });
    if (!account || !(await this.passwords.verify(input.currentPassword, account.passwordHash))) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'A senha atual não confere.',
        [{ field: 'currentPassword', code: 'wrong_password', message: 'A senha atual não confere.' }]);
    }
    const passwordHash = await this.passwords.hash(input.newPassword);
    await this.prisma.$transaction([
      this.prisma.memberAppAccount.update({ where: { id: m.accountId }, data: { passwordHash } }),
      this.prisma.memberAppSession.updateMany({
        where: { accountId: m.accountId, revokedAt: null, NOT: { familyId: m.sessionFamilyId } }, data: { revokedAt: new Date() },
      }),
    ]);
    await this.audit.record({ organizationId: m.organizationId, actorUserId: null, action: 'member_app.password_changed', resourceType: 'member',
      resourceId: m.memberId, ...meta });
  }

  sessions(m: AuthenticatedMember, limit: number): Promise<WorkoutSessionListResponse> {
    return this.workouts.listSessions(m.organizationId, m.memberId, limit);
  }

  /** Última entrada de hoje, pela recepção (inclusive liberação manual) ou pela catraca. */
  async checkInStatus(m: AuthenticatedMember): Promise<MemberCheckInStatus> {
    const [rules, tz] = await Promise.all([this.rules.resolve(m.organizationId), this.timezone(m.organizationId)]);
    const now = new Date();
    const since = Math.min(startOfBusinessDay(businessDateOf(now, tz), tz).getTime(), now.getTime() - CHECK_IN_CARRY_MS);
    const entry = await this.prisma.auditLog.findFirst({
      where: {
        organizationId: m.organizationId, resourceType: 'member', resourceId: m.memberId,
        action: { in: ['access.check_in', 'access.manual_override'] }, createdAt: { gte: new Date(since) },
      },
      orderBy: { createdAt: 'desc' }, select: { createdAt: true },
    });
    return { requiredForWorkout: rules.workoutRequiresCheckIn, checkedInAt: entry?.createdAt.toISOString() ?? null };
  }

  async logSession(m: AuthenticatedMember, input: LogSession, meta: MutationMeta): Promise<WorkoutSession> {
    const checkIn = await this.checkInStatus(m);
    if (checkIn.requiredForWorkout && !checkIn.checkedInAt) {
      throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Faça o check-in na academia para registrar o treino.',
        [{ field: 'planId', code: 'check_in_required', message: 'Check-in de hoje não encontrado.' }]);
    }
    return this.workouts.logSession(m.organizationId, null, input, meta, m.memberId);
  }

  async progress(m: AuthenticatedMember): Promise<MemberAppProgress> {
    const on = await this.modulesOn(m.organizationId);
    const crossfitEnabled = on.has('crossfit');
    const [progress, assessments, member] = await Promise.all([
      this.progressService.progress(m.organizationId, true, m.memberId, 12),
      on.has('assessments') ? this.assessments.list(m.organizationId, m.memberId, MANNEQUIN_HISTORY) : Promise.resolve({ items: [] as Assessment[] }),
      this.prisma.member.findFirst({ where: { organizationId: m.organizationId, id: m.memberId }, select: { mannequinLook: true } }),
    ]);
    const summary = (a: Assessment | undefined) => a
      ? { assessedOn: a.assessedOn, weightKg: a.weightKg, bodyFatPercent: a.composition.bodyFatPercent, bmi: a.composition.bmi, leanMassKg: a.composition.leanMassKg }
      : null;
    return MemberAppProgressSchema.parse({
      progress,
      assessment: summary(assessments.items[0]),
      previousAssessment: summary(assessments.items[1]),
      wods: crossfitEnabled ? await this.crossfit.memberHistory(m.organizationId, m.memberId) : null,
      body: { look: parseLook(member?.mannequinLook), entries: [...assessments.items].reverse().map(mannequinEntry) },
    });
  }

  /** O aluno escolhe a aparência do próprio manequim (pele, roupa e cores). Só muda a aparência. */
  async saveMannequinLook(m: AuthenticatedMember, body: unknown): Promise<MannequinLook> {
    const parsed = MannequinLookSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Escolha uma opção da lista.',
        parsed.error.issues.map((i) => ({ field: i.path.join('.') || 'body', code: i.code, message: i.message })));
    }
    await this.prisma.member.update({ where: { organizationId_id: { organizationId: m.organizationId, id: m.memberId } }, data: { mannequinLook: parsed.data } });
    return parsed.data;
  }

  async wods(m: AuthenticatedMember, from: string, to: string): Promise<WodListResponse> {
    return this.crossfit.list(m.organizationId, from, to);
  }

  /** WOD com ranking: o aluno vê o próprio nome inteiro e os outros como "Ana S.", sem observações. */
  async wod(m: AuthenticatedMember, wodId: string): Promise<MemberWod> {
    const detail = await this.crossfit.get(m.organizationId, wodId);
    const tz = await this.timezone(m.organizationId);
    const today = businessDateOf(new Date(), tz);
    const mine = detail.results.find((r) => r.memberId === m.memberId);
    const short = (memberId: string, name: string) => (memberId === m.memberId ? name : shortName(name));
    return MemberWodSchema.parse({
      ...detail,
      results: detail.results.map((r) => ({ ...r, memberName: short(r.memberId, r.memberName), notes: r.memberId === m.memberId ? r.notes : null })),
      benchmarkBoard: detail.benchmarkBoard.map((b) => ({ ...b, memberName: short(b.memberId, b.memberName) })),
      canSubmit: detail.scoreType !== 'NONE' && detail.date <= today && detail.date >= addDays(today, -MEMBER_WOD_RESULT_WINDOW_DAYS),
      myResultId: mine?.id ?? null,
    });
  }

  async saveWodResult(m: AuthenticatedMember, wodId: string, body: SaveResultBody, meta: MutationMeta): Promise<MemberWod> {
    const current = await this.wod(m, wodId);
    if (!current.canSubmit) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR',
        current.scoreType === 'NONE' ? 'Este WOD não tem resultado para lançar.' : `Resultado só pode ser lançado até ${MEMBER_WOD_RESULT_WINDOW_DAYS} dias depois do WOD.`);
    }
    const parsed = SaveWodResultSchema.safeParse({ ...body, memberId: m.memberId });
    if (!parsed.success) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Confira o resultado.',
        parsed.error.issues.map((i) => ({ field: i.path.join('.') || 'body', code: i.code, message: i.message })));
    }
    await this.crossfit.saveResult(m.organizationId, null, wodId, parsed.data, meta);
    return this.wod(m, wodId);
  }

  checkinCode(m: AuthenticatedMember): CheckinCode {
    const { code, expiresAt } = this.checkinCodes.issue(m.organizationId, m.memberId);
    return { code, expiresAt: expiresAt.toISOString() };
  }
}
