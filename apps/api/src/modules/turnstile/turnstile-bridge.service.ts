import { createHash } from 'node:crypto';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma, type AccessDevice, type TurnstileEvent, type TurnstilePerson } from '@prisma/client';
import {
  turnstileMessage, type BridgeDecision, type BridgeDeviceInfo, type BridgeEntryInput, type BridgeHello, type BridgePerson,
} from '@shapeiro/contracts';
import { addDays, businessDateOf, diffDays } from '../../common/utils/business-time';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { BusinessRulesService } from '../business-rules/business-rules.service';
import { CheckinCodeService } from '../member-app/checkin-code.service';
import { TurnstileService } from './turnstile.service';

/** Sem a catraca confirmar o giro, a entrada liberada conta depois deste tempo (nem todo modelo avisa). */
const CONFIRM_MS = 30_000;
const SETTLE_EVERY_MS = 15_000;
const CLEANUP_EVERY_MS = 6 * 3_600_000;
const DAY = 86_400_000;
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

interface Resolved { person: TurnstilePerson; memberId: string | null; userId: string | null; number: number | null; name: string | null; denied?: string }

@Injectable()
export class TurnstileBridgeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TurnstileBridgeService.name);
  private readonly timers: NodeJS.Timeout[] = [];
  /** QR já usado numa catraca: o print da tela não deixa um amigo passar atrás. */
  private readonly usedCodes = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService, private readonly access: AccessService, private readonly audit: AuditService,
    private readonly rules: BusinessRulesService, private readonly codes: CheckinCodeService, private readonly turnstiles: TurnstileService,
  ) {}

  onModuleInit(): void {
    const run = (what: string, job: () => Promise<unknown>) => () => void job().catch((e: unknown) => this.logger.error(`${what}: ${e instanceof Error ? e.message : String(e)}`));
    this.timers.push(setInterval(run('entradas da catraca', () => this.settle()), SETTLE_EVERY_MS));
    this.timers.push(setInterval(run('limpeza de rostos', () => this.forgetOldPeople()), CLEANUP_EVERY_MS));
    for (const t of this.timers) t.unref();
  }
  onModuleDestroy(): void { for (const t of this.timers) clearInterval(t); }

  async hello(device: AccessDevice, input: BridgeHello): Promise<BridgeDeviceInfo> {
    const [org] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({ where: { id: device.organizationId }, select: { name: true, brandName: true } }),
      this.prisma.accessDevice.update({
        where: { id: device.id }, data: { lastSeenAt: new Date(), bridgeVersion: input.version, deviceOnline: input.deviceOnline, deviceInfo: input.deviceInfo },
      }),
    ]);
    return {
      id: device.id, name: device.name, kind: device.kind, enabled: device.enabled, academy: org.brandName || org.name,
      entrySide: device.entrySide === 'anticlockwise' ? 'anticlockwise' : 'clockwise',
    };
  }

  // --- Entrada -----------------------------------------------------------------------------------

  private async resolve(device: AccessDevice, input: BridgeEntryInput): Promise<Resolved> {
    const none: Resolved = { person: 'UNKNOWN', memberId: null, userId: null, number: null, name: null };
    const organizationId = device.organizationId;
    if (input.qr !== undefined) {
      const memberId = this.codes.verify(organizationId, input.qr);
      if (!memberId) return { ...none, denied: 'QR inválido ou vencido.' };
      const now = Date.now();
      for (const [code, exp] of this.usedCodes) if (exp < now) this.usedCodes.delete(code);
      const key = createHash('sha256').update(`${organizationId}.${input.qr}`).digest('base64url');
      if (this.usedCodes.has(key)) return { ...none, denied: 'Este QR já foi usado.' };
      this.usedCodes.set(key, now + 120_000);
      const m = await this.prisma.member.findFirst({ where: { id: memberId, organizationId, deletedAt: null }, select: { fullName: true, socialName: true } });
      return m ? { person: 'MEMBER', memberId, userId: null, number: null, name: m.socialName || m.fullName } : none;
    }
    const identity = await this.prisma.accessIdentity.findFirst({
      where: { organizationId, ...(input.number !== undefined ? { number: input.number } : { cardNumber: input.card!.replace(/^0+(?=\d)/, '') }) },
      include: {
        member: { select: { fullName: true, socialName: true, deletedAt: true } },
        user: { select: { fullName: true, displayName: true, status: true, deletedAt: true } },
      },
    });
    if (identity?.member && !identity.member.deletedAt) {
      return { person: 'MEMBER', memberId: identity.memberId, userId: null, number: identity.number, name: identity.member.socialName || identity.member.fullName };
    }
    if (identity?.user) {
      const active = identity.user.status === 'ACTIVE' && !identity.user.deletedAt;
      return { person: 'STAFF', memberId: null, userId: identity.userId, number: identity.number, name: identity.user.displayName || identity.user.fullName,
        ...(active ? {} : { denied: 'Acesso da equipe desativado.' }) };
    }
    return none;
  }

  private decisionOf(event: TurnstileEvent, number: number | null, daysLeft: number | null = null): BridgeDecision {
    const name = event.personName ?? '';
    return {
      allowed: event.allowed, number, name, attention: event.accessStatus === 'GRACE',
      message: event.person === 'UNKNOWN' && event.method === 'QR' ? event.reason
        : event.person === 'STAFF' && event.allowed ? `Olá, ${firstName(name)}!`
          : turnstileMessage(event.allowed, firstName(name), event.person === 'UNKNOWN' ? 'UNKNOWN' : event.accessStatus, daysLeft),
    };
  }

  async entry(device: AccessDevice, input: BridgeEntryInput): Promise<BridgeDecision> {
    const seen = await this.prisma.turnstileEvent.findUnique({ where: { deviceId_externalId: { deviceId: device.id, externalId: input.externalId } } });
    if (seen) return this.decisionOf(seen, input.number ?? null);

    const who = await this.resolve(device, input);
    let allowed = false;
    let reason = who.denied ?? 'Cadastro não encontrado na catraca.';
    let status: string | null = null;
    let daysLeft: number | null = null;
    if (who.person === 'STAFF' && !who.denied) { allowed = true; reason = 'Equipe'; }
    if (who.person === 'MEMBER' && who.memberId) {
      const d = await this.access.evaluateForDevice(device.organizationId, device.unitId, who.memberId, input.offline ? new Date(input.offline.at) : undefined);
      if (d) {
        allowed = d.allowed; reason = d.reason; status = d.status;
        if (d.allowed && !input.offline) daysLeft = await this.daysLeft(device.organizationId, who.memberId);
      }
    }
    if (!device.enabled && allowed) { allowed = false; reason = 'Catraca desligada no sistema.'; }
    // Sem internet a ponte já abriu (ou não) a catraca: aqui só se registra o que aconteceu
    if (input.offline) allowed = input.offline.allowed;

    const at = input.offline ? new Date(Math.min(Date.now(), new Date(input.offline.at).getTime())) : new Date();
    let event: TurnstileEvent;
    try {
      event = await this.prisma.turnstileEvent.create({
        data: {
          organizationId: device.organizationId, deviceId: device.id, externalId: input.externalId, person: who.person, memberId: who.memberId,
          userId: who.userId, personName: who.name?.slice(0, 160) ?? null, method: input.method, allowed, reason: reason.slice(0, 300), accessStatus: status,
          offline: Boolean(input.offline), passed: input.offline?.passed ?? null, at,
          // Só aluno liberado espera o giro para contar; o resto já nasce resolvido
          countedAt: who.person === 'MEMBER' && allowed ? null : at,
        },
      });
    } catch (error) {
      // A ponte reenviou enquanto a primeira ainda gravava
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return this.entry(device, input);
      throw error;
    }
    if (who.person === 'MEMBER' && !allowed) {
      await this.audit.record({ organizationId: device.organizationId, unitId: device.unitId, action: 'access.denied', resourceType: 'member',
        resourceId: who.memberId, metadata: { status, via: 'turnstile', method: input.method }, occurredAt: at });
    }
    // Relé não avisa se girou: conta na hora
    if (who.person === 'MEMBER' && allowed && (device.kind === 'RELAY' || event.passed !== null || input.offline)) await this.count(event);
    return this.decisionOf(event, who.number, daysLeft);
  }

  private async daysLeft(organizationId: string, memberId: string): Promise<number | null> {
    const s = (await this.access.summarize(organizationId, [memberId])).get(memberId);
    if (!s?.dueDate) return null;
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    return diffDays(businessDateOf(new Date(), org?.timezone ?? 'America/Sao_Paulo'), s.dueDate);
  }

  async turn(device: AccessDevice, externalId: string, passed: boolean): Promise<void> {
    const event = await this.prisma.turnstileEvent.findUnique({ where: { deviceId_externalId: { deviceId: device.id, externalId } } });
    if (!event || event.passed !== null) return;
    const updated = await this.prisma.turnstileEvent.update({ where: { id: event.id }, data: { passed } });
    if (updated.countedAt === null) await this.count(updated);
  }

  /** Vira check-in: uma vez por passagem; desistiu ou voltou logo em seguida não conta de novo. */
  private async count(event: TurnstileEvent): Promise<void> {
    const claimed = await this.prisma.turnstileEvent.updateMany({ where: { id: event.id, countedAt: null }, data: { countedAt: new Date() } });
    if (claimed.count === 0 || event.passed === false || !event.memberId) return;
    const { turnstileReentryMinutes } = await this.rules.resolve(event.organizationId);
    if (turnstileReentryMinutes > 0) {
      const recent = await this.prisma.auditLog.count({
        where: {
          organizationId: event.organizationId, resourceType: 'member', resourceId: event.memberId, action: { in: ['access.check_in', 'access.manual_override'] },
          createdAt: { gte: new Date(event.at.getTime() - turnstileReentryMinutes * 60_000), lte: event.at },
        },
      });
      if (recent > 0) return;
    }
    const device = await this.prisma.accessDevice.findUnique({ where: { id: event.deviceId }, select: { unitId: true } });
    await this.audit.record({
      organizationId: event.organizationId, unitId: device?.unitId ?? null, action: 'access.check_in', resourceType: 'member', resourceId: event.memberId,
      metadata: { status: event.accessStatus, via: 'turnstile', method: event.method, offline: event.offline }, occurredAt: event.at,
    });
  }

  async settle(now = new Date()): Promise<number> {
    const rows = await this.prisma.turnstileEvent.findMany({
      where: { countedAt: null, allowed: true, at: { lt: new Date(now.getTime() - CONFIRM_MS) } }, orderBy: { at: 'asc' }, take: 200,
    });
    for (const row of rows) await this.count(row);
    return rows.length;
  }

  // --- Lista para funcionar sem internet -----------------------------------------------------------

  async people(device: AccessDevice): Promise<{ version: string; people: BridgePerson[] }> {
    const organizationId = device.organizationId;
    const rows = await this.prisma.accessIdentity.findMany({
      where: { organizationId }, orderBy: { number: 'asc' },
      include: { member: { select: { fullName: true, socialName: true, deletedAt: true } }, user: { select: { fullName: true, displayName: true, status: true, deletedAt: true } } },
    });
    const memberIds = rows.filter((r) => r.memberId && r.member && !r.member.deletedAt).map((r) => r.memberId!);
    const [access, rules, org] = await Promise.all([
      this.access.summarize(organizationId, memberIds), this.rules.resolve(organizationId),
      this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } }),
    ]);
    const today = businessDateOf(new Date(), org?.timezone ?? 'America/Sao_Paulo');
    const people: BridgePerson[] = [];
    for (const r of rows) {
      if (r.user) {
        const name = r.user.displayName || r.user.fullName;
        const ok = r.user.status === 'ACTIVE' && !r.user.deletedAt;
        people.push({ number: r.number, name, card: r.cardNumber, allowed: ok, until: null, message: ok ? `Olá, ${firstName(name)}!` : 'Fale com a recepção' });
        continue;
      }
      const a = r.memberId ? access.get(r.memberId) : undefined;
      if (!r.member || !a) continue;
      const name = r.member.socialName || r.member.fullName;
      // Quem cancelou entra só até o fim do que pagou; os outros têm a tolerância da academia
      const limit = a.dueDate ? addDays(a.dueDate, a.status === 'CANCELED' ? 0 : rules.accessGraceDays) : today;
      people.push({
        number: r.number, name, card: r.cardNumber, allowed: a.allowed, until: a.allowed ? (limit < today ? today : limit) : today,
        message: turnstileMessage(a.allowed, firstName(name), a.status, null),
      });
    }
    return { version: createHash('sha256').update(JSON.stringify(people)).digest('hex').slice(0, 24), people };
  }

  // --- LGPD: rosto não fica para sempre ------------------------------------------------------------

  /** Apaga rosto e cartão de quem saiu da equipe, de quem foi excluído e de quem está sem plano há X dias. */
  async forgetOldPeople(now = new Date()): Promise<number> {
    const rows = await this.prisma.accessIdentity.findMany({
      where: { OR: [{ faceAt: { not: null } }, { cardNumber: { not: null } }] },
      include: {
        user: { select: { status: true, deletedAt: true } },
        member: { select: { deletedAt: true, subscriptions: { where: { deletedAt: null }, select: { status: true, currentPeriodEnd: true, endsAt: true } },
          holder: { select: { subscriptions: { where: { deletedAt: null }, select: { status: true, currentPeriodEnd: true, endsAt: true } } } } } },
      },
    });
    let count = 0;
    const daysByOrg = new Map<string, number>();
    for (const r of rows) {
      let why: string | null = null;
      if (r.user) { if (r.user.deletedAt || r.user.status !== 'ACTIVE') why = 'saiu da equipe'; }
      else if (!r.member || r.member.deletedAt) why = 'cadastro excluído';
      else {
        if (!daysByOrg.has(r.organizationId)) daysByOrg.set(r.organizationId, (await this.rules.resolve(r.organizationId)).turnstileForgetDays);
        const subs = [...r.member.subscriptions, ...(r.member.holder?.subscriptions ?? [])];
        const open = subs.some((s) => s.status === 'FROZEN' || (s.status !== 'EXPIRED' && !(s.currentPeriodEnd ?? s.endsAt)));
        const last = Math.max(r.updatedAt.getTime(), ...subs.map((s) => (s.currentPeriodEnd ?? s.endsAt)?.getTime() ?? 0));
        if (!open && last < now.getTime() - daysByOrg.get(r.organizationId)! * DAY) why = 'sem plano há muito tempo';
      }
      if (why) { await this.turnstiles.forget(r.organizationId, null, r, why); count += 1; }
    }
    return count;
  }
}
