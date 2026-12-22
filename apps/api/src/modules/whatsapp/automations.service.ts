import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ABSENCE_KEYS, ABSENCE_LIMITS, AUTOMATIONS, AUTOMATION_LIMITS, automationDefinition, canSendNow, isAbsenceKey, normalizePhone, phoneKey, renderTemplate, unknownVariables,
  type AutomationKey, type UpdateAutomationInput, type WaAutomation, type WaAutomationList, type WaAutomationPreview,
} from '@shapeiro/contracts';
import { HttpStatus } from '@nestjs/common';
import { ApiException } from '../../common/exceptions/api.exception';
import { addDays, ageOn, businessDateOf, businessHourOf, dateColumnToBusinessDate, diffDays, startOfBusinessDay } from '../../common/utils/business-time';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { LeadsService } from './leads.service';
import { WaSendError } from './whatsapp-transport';
import { WhatsappService } from './whatsapp.service';

const TICK_MS = 15_000;
const DAY = 86_400_000;
/** Se o computador ficou desligado no dia certo, o aviso ainda sai até 2 dias depois. Mais velho que isso não sai mais. */
const LAG_DAYS = 2;
/** Sem nenhuma entrada nem treino nesses dias, a academia não está registrando presença: ninguém é dado como sumido. */
const PRESENCE_DAYS = 3;
const CHECK_IN = ['access.check_in', 'access.manual_override'];
const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' ');
const brDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

interface Config { enabled: boolean; template: string; days: number }
export interface Candidate { key: AutomationKey; dedupeKey: string; name: string; phone: string | null; memberId: string | null; leadId: string | null; values: Record<string, string> }
interface Clock { today: string; tz: string; academy: string; now: Date }
const PERSON = {
  id: true, fullName: true, socialName: true, phone: true, birthDate: true, legalGuardianPhone: true, status: true, deletedAt: true,
  legalGuardianMember: { select: { phone: true } },
} satisfies Prisma.MemberSelect;
type Person = Prisma.MemberGetPayload<{ select: typeof PERSON }>;

@Injectable()
export class AutomationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Avisos');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private readonly nextAt = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService, private readonly access: AccessService, private readonly audit: AuditService,
    private readonly whatsapp: WhatsappService, private readonly leads: LeadsService,
  ) {}

  onModuleInit(): void { this.timer = setInterval(() => void this.tick(), TICK_MS); this.timer.unref(); }
  onModuleDestroy(): void { if (this.timer) clearInterval(this.timer); }

  // --- Configuração ------------------------------------------------------------------------------

  private async configs(organizationId: string): Promise<Map<AutomationKey, Config>> {
    const rows = await this.prisma.waAutomation.findMany({ where: { organizationId } });
    const saved = new Map(rows.map((r) => [r.key, r]));
    return new Map(AUTOMATIONS.map((a) => {
      const r = saved.get(a.key);
      return [a.key, { enabled: r?.enabled ?? false, template: r?.template ?? a.template, days: r?.days ?? a.days?.default ?? 0 }];
    }));
  }

  private async clock(organizationId: string, now = new Date()): Promise<Clock> {
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true, brandName: true, timezone: true } });
    return { today: businessDateOf(now, org.timezone), tz: org.timezone, academy: org.brandName || org.name, now };
  }

  async list(organizationId: string): Promise<WaAutomationList> {
    const { today, tz } = await this.clock(organizationId);
    const [configs, month, sentToday, returned] = await Promise.all([
      this.configs(organizationId),
      this.prisma.waAutomationSend.groupBy({ by: ['key'], where: { organizationId, ok: true, createdAt: { gte: new Date(Date.now() - 30 * DAY) } }, _count: true }),
      this.prisma.waAutomationSend.count({ where: { organizationId, ok: true, createdAt: { gte: startOfBusinessDay(today, tz) } } }),
      this.returned(organizationId),
    ]);
    const counts = new Map(month.map((m) => [m.key, m._count]));
    return { items: [...configs].map(([key, c]): WaAutomation => ({ key, ...c, sentLast30Days: counts.get(key) ?? 0, returnedLast30Days: isAbsenceKey(key) ? returned.get(key) ?? 0 : null })), sentToday };
  }

  /** Última entrada ou último treino registrado de cada aluno. */
  private async lastSeen(organizationId: string, ids: string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const [checkIns, sessions] = await Promise.all([
      this.prisma.auditLog.groupBy({ by: ['resourceId'], where: { organizationId, resourceType: 'member', action: { in: CHECK_IN }, resourceId: { in: ids } }, _max: { createdAt: true } }),
      this.prisma.workoutSession.groupBy({ by: ['memberId'], where: { organizationId, memberId: { in: ids } }, _max: { performedAt: true } }),
    ]);
    const last = new Map<string, number>();
    for (const r of checkIns) if (r.resourceId && r._max.createdAt) last.set(r.resourceId, r._max.createdAt.getTime());
    for (const r of sessions) if (r._max.performedAt) last.set(r.memberId, Math.max(last.get(r.memberId) ?? 0, r._max.performedAt.getTime()));
    return last;
  }

  /** Quantos dos avisados nos últimos 30 dias apareceram depois do aviso. */
  private async returned(organizationId: string): Promise<Map<string, number>> {
    const sends = await this.prisma.waAutomationSend.findMany({
      where: { organizationId, ok: true, key: { in: [...ABSENCE_KEYS] }, createdAt: { gte: new Date(Date.now() - 30 * DAY) } }, select: { key: true, dedupeKey: true, createdAt: true },
    });
    const memberOf = (dedupeKey: string) => dedupeKey.split(':')[0]!;
    const last = await this.lastSeen(organizationId, [...new Set(sends.map((s) => memberOf(s.dedupeKey)))]);
    const out = new Map<string, number>();
    for (const s of sends) if ((last.get(memberOf(s.dedupeKey)) ?? 0) > s.createdAt.getTime()) out.set(s.key, (out.get(s.key) ?? 0) + 1);
    return out;
  }

  private check(key: AutomationKey, input: UpdateAutomationInput): void {
    const def = automationDefinition(key);
    const unknown = input.template ? unknownVariables(input.template, def.variables) : [];
    if (unknown.length > 0) {
      const message = `Não existe ${unknown.map((v) => `{${v}}`).join(', ')} neste aviso. Use ${def.variables.map((v) => `{${v}}`).join(', ')}.`;
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', message, [{ field: 'template', code: 'unknown_variable', message }]);
    }
    if (input.days !== undefined && def.days && (input.days < def.days.min || input.days > def.days.max)) {
      const message = `Escolha de ${def.days.min} a ${def.days.max} dias.`;
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', message, [{ field: 'days', code: 'out_of_range', message }]);
    }
  }

  async update(organizationId: string, userId: string, key: AutomationKey, input: UpdateAutomationInput): Promise<WaAutomationList> {
    this.check(key, input);
    const current = (await this.configs(organizationId)).get(key)!;
    const next = { ...current, ...input };
    await this.prisma.waAutomation.upsert({ where: { organizationId_key: { organizationId, key } }, update: next, create: { organizationId, key, ...next } });
    await this.audit.record({ organizationId, actorUserId: userId, action: 'whatsapp.automation_updated', resourceType: 'whatsapp_automation', resourceId: key, metadata: { enabled: next.enabled, days: next.days } });
    return this.list(organizationId);
  }

  /** "Se eu ligar agora, quem recebe hoje?" Nada é enviado. */
  async preview(organizationId: string, key: AutomationKey, input: UpdateAutomationInput): Promise<WaAutomationPreview> {
    this.check(key, input);
    const clock = await this.clock(organizationId);
    const config = { ...(await this.configs(organizationId)).get(key)!, ...input };
    const all = await this.candidates(organizationId, key, config, clock);
    const ready = await this.pending(organizationId, all);
    return {
      total: ready.length, withoutPhone: all.filter((c) => !phoneKey(c.phone)).length,
      items: ready.slice(0, 5).map((c) => ({ name: c.name, phone: normalizePhone(c.phone)!, text: renderTemplate(config.template, c.values) })),
    };
  }

  // --- Quem recebe -------------------------------------------------------------------------------

  /** Menor de idade: o recado vai para o responsável. */
  private phoneOf(p: Person, today: string): string | null {
    const minor = p.birthDate ? ageOn(dateColumnToBusinessDate(p.birthDate), today) < 18 : false;
    return (minor ? p.legalGuardianPhone || p.legalGuardianMember?.phone : null) || p.phone;
  }

  async candidates(organizationId: string, key: AutomationKey, config: Config, clock: Clock): Promise<Candidate[]> {
    const { today, tz, academy, now } = clock;
    const col = (date: string) => new Date(`${date}T00:00:00.000Z`);
    const of = (p: Person, dedupeKey: string, values: Record<string, string> = {}): Candidate => {
      const name = p.socialName || p.fullName;
      return { key, dedupeKey, name, phone: this.phoneOf(p, today), memberId: p.id, leadId: null, values: { nome: firstName(name), academia: academy, ...values } };
    };
    const alive = (p: Person) => p.deletedAt === null && p.status !== 'BLOCKED';

    if (key === 'DUE_SOON' || key === 'OVERDUE') {
      const from = key === 'DUE_SOON' ? today : addDays(today, -config.days - LAG_DAYS);
      const to = key === 'DUE_SOON' ? addDays(today, config.days) : addDays(today, -config.days);
      const rows = await this.prisma.charge.findMany({
        where: { organizationId, status: 'OPEN', dueDate: { gte: key === 'DUE_SOON' && config.days > LAG_DAYS ? col(addDays(to, -LAG_DAYS)) : col(from), lte: col(to) } },
        orderBy: { dueDate: 'asc' }, include: { member: { select: PERSON } },
      });
      return rows.filter((r) => alive(r.member)).map((r) => of(r.member, r.id, { valor: brl(r.amountCents), vencimento: brDate(dateColumnToBusinessDate(r.dueDate)) }));
    }

    if (key === 'WELCOME') {
      const rows = await this.prisma.subscription.findMany({
        where: { organizationId, deletedAt: null, status: 'ACTIVE', previousSubscriptionId: null, importedAt: null, startsAt: { lte: now }, createdAt: { gte: new Date(now.getTime() - DAY) } },
        include: { member: { select: { ...PERSON, _count: { select: { subscriptions: true } } } }, plan: { select: { name: true, billingCycle: true } } },
      });
      // Quem está voltando ou só comprou a diária não é recém-chegado
      return rows.filter((r) => alive(r.member) && r.member._count.subscriptions === 1 && r.plan.billingCycle !== 'DAILY').map((r) => of(r.member, r.id, { plano: r.plan.name }));
    }

    if (key === 'PLAN_ENDING') {
      const until = startOfBusinessDay(addDays(today, config.days + 1), tz);
      const rows = await this.prisma.subscription.findMany({
        where: { organizationId, deletedAt: null, autoRenew: false, status: { in: ['ACTIVE', 'PAST_DUE'] }, currentPeriodEnd: { gte: now, lt: until } },
        include: { member: { select: PERSON }, plan: { select: { name: true, billingCycle: true } } },
      });
      return rows.filter((r) => alive(r.member) && r.plan.billingCycle !== 'DAILY').map((r) => {
        const end = businessDateOf(r.currentPeriodEnd!, tz);
        return of(r.member, `${r.id}:${end}`, { plano: r.plan.name, vencimento: brDate(end) });
      });
    }

    if (key === 'TRIAL_REMINDER') {
      const rows = await this.prisma.lead.findMany({ where: { organizationId, deletedAt: null, stage: 'TRIAL', trialAt: { gt: now, lte: new Date(now.getTime() + DAY) } } });
      return rows.map((r) => {
        const date = businessDateOf(r.trialAt!, tz);
        const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(r.trialAt!);
        return {
          key, dedupeKey: `${r.id}:${r.trialAt!.toISOString()}`, name: r.name, phone: r.phone, memberId: null, leadId: r.id,
          values: { nome: firstName(r.name), academia: academy, dia: date === today ? 'hoje' : 'amanhã', hora: time },
        };
      });
    }

    // Sumidos e BIRTHDAY: só quem tem plano em vigor
    const live = await this.prisma.member.findMany({
      where: { organizationId, deletedAt: null, status: { not: 'BLOCKED' }, subscriptions: { some: { deletedAt: null, status: 'ACTIVE', OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gte: now } }] } } },
      select: { ...PERSON, createdAt: true, subscriptions: { where: { deletedAt: null, status: 'ACTIVE' }, select: { startsAt: true, importedAt: true, plan: { select: { billingCycle: true } } } } },
    });
    if (key === 'BIRTHDAY') {
      const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      const days = [today.slice(5), ...(today.endsWith('02-28') && !leap(Number(today.slice(0, 4))) ? ['02-29'] : [])];
      return live.filter((m) => m.birthDate && days.includes(dateColumnToBusinessDate(m.birthDate).slice(5))).map((m) => of(m, `${m.id}:${today.slice(0, 4)}`));
    }

    const regular = live.filter((m) => m.subscriptions.some((s) => s.plan.billingCycle !== 'DAILY'));
    const ids = regular.map((m) => m.id);
    const [last, access, first] = await Promise.all([
      this.lastSeen(organizationId, ids),
      this.access.summarize(organizationId, ids, now),
      key === 'ABSENT_AGAIN'
        ? this.prisma.waAutomationSend.findMany({ where: { organizationId, key: 'ABSENT', ok: true, createdAt: { lte: new Date(now.getTime() - ABSENCE_LIMITS.gapDays * DAY) } }, select: { dedupeKey: true } })
        : null,
    ]);
    // Catraca parada ou entrada que ninguém registra: "faz dias que você não vem" sairia para quem treinou ontem
    if (![...last.values()].some((at) => at >= now.getTime() - PRESENCE_DAYS * DAY)) return [];
    const warned = first && new Set(first.map((f) => f.dedupeKey));
    const out: Array<Candidate & { away: number }> = [];
    for (const m of regular) {
      // Quem está devendo recebe a cobrança, não o "sentimos sua falta"
      if (access.get(m.id)?.status !== 'ACTIVE') continue;
      // Importado: a frequência antiga não veio junto, então a contagem começa na importação
      const seenAt = last.get(m.id);
      const since = seenAt ?? Math.max(...m.subscriptions.map((s) => (s.importedAt ?? s.startsAt).getTime()));
      const seen = businessDateOf(new Date(since), tz);
      const away = diffDays(seen, today);
      // Sem nenhuma visita registrada: só no dia certo, porque não dá para saber há quanto tempo a pessoa não vem
      const until = seenAt === undefined ? config.days + LAG_DAYS : Math.max(ABSENCE_LIMITS.maxDays, config.days + LAG_DAYS);
      if (away < config.days || away > until) continue;
      const candidate = of(m, `${m.id}:${seen}`, { dias: String(away) });
      if (!warned || warned.has(candidate.dedupeKey)) out.push({ ...candidate, away });
    }
    return out.sort((a, b) => a.away - b.away);
  }

  /** Tira quem já recebeu este aviso, quem pediu para parar, quem já recebeu algum hoje e quem está sem telefone. */
  private async pending(organizationId: string, all: Candidate[]): Promise<Candidate[]> {
    const withPhone = all.filter((c) => phoneKey(c.phone));
    if (withPhone.length === 0) return [];
    const keys = [...new Set(withPhone.map((c) => phoneKey(c.phone)!))];
    const { today, tz } = await this.clock(organizationId);
    const [sent, stopped, todays] = await Promise.all([
      this.prisma.waAutomationSend.findMany({ where: { organizationId, key: { in: [...new Set(withPhone.map((c) => c.key))] }, dedupeKey: { in: withPhone.map((c) => c.dedupeKey) } }, select: { key: true, dedupeKey: true } }),
      this.prisma.waConversation.findMany({ where: { organizationId, phoneKey: { in: keys }, optedOutAt: { not: null } }, select: { phoneKey: true } }),
      this.prisma.waAutomationSend.findMany({ where: { organizationId, phoneKey: { in: keys }, createdAt: { gte: startOfBusinessDay(today, tz) } }, select: { phoneKey: true } }),
    ]);
    const done = new Set(sent.map((s) => `${s.key}|${s.dedupeKey}`));
    const blocked = new Set([...stopped, ...todays].map((s) => s.phoneKey));
    const seen = new Set<string>();
    return withPhone.filter((c) => {
      const key = phoneKey(c.phone)!;
      if (done.has(`${c.key}|${c.dedupeKey}`) || blocked.has(key) || seen.has(key)) return false;
      seen.add(key); // irmãos no mesmo número: um aviso por dia
      return true;
    });
  }

  // --- Envio, um por vez e sem pressa -------------------------------------------------------------

  async tick(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const orgs = await this.prisma.organizationModule.findMany({ where: { moduleKey: 'crm', enabled: true, organization: { deletedAt: null, status: 'ACTIVE' } }, select: { organizationId: true } });
      for (const { organizationId } of orgs) {
        if (!this.whatsapp.isConnected(organizationId) || (this.nextAt.get(organizationId) ?? 0) > now.getTime()) continue;
        try { await this.sendNext(organizationId, now); } catch (e) { this.logger.error(e instanceof Error ? e.message : String(e)); }
      }
    } catch (e) { this.logger.error(e instanceof Error ? e.message : String(e)); } finally { this.running = false; }
  }

  /** Recalcula antes de cada envio: quem pagou há um minuto não recebe cobrança. */
  async sendNext(organizationId: string, now = new Date()): Promise<'sent' | 'failed' | 'idle' | 'closed'> {
    const clock = await this.clock(organizationId, now);
    const weekday = new Date(`${clock.today}T12:00:00.000Z`).getUTCDay();
    if (!canSendNow(businessHourOf(now, clock.tz), weekday)) return 'closed';
    const sentToday = await this.prisma.waAutomationSend.count({ where: { organizationId, createdAt: { gte: startOfBusinessDay(clock.today, clock.tz) } } });
    if (sentToday >= AUTOMATION_LIMITS.perDay) return 'closed';
    await this.leads.syncWon(organizationId);
    const all: Candidate[] = [];
    const configs = await this.configs(organizationId);
    const absenceToday = await this.prisma.waAutomationSend.count({ where: { organizationId, key: { in: [...ABSENCE_KEYS] }, createdAt: { gte: startOfBusinessDay(clock.today, clock.tz) } } });
    for (const [key, config] of configs) if (config.enabled && !(isAbsenceKey(key) && absenceToday >= ABSENCE_LIMITS.perDay)) all.push(...await this.candidates(organizationId, key, config, clock));
    const next = (await this.pending(organizationId, all))[0];
    if (!next) { this.nextAt.set(organizationId, now.getTime() + 5 * 60_000); return 'idle'; }

    const phone = normalizePhone(next.phone)!;
    const key = phoneKey(next.phone)!;
    let claim: { id: string };
    try {
      claim = await this.prisma.waAutomationSend.create({ data: { organizationId, key: next.key, dedupeKey: next.dedupeKey, phoneKey: key, personName: next.name.slice(0, 160) }, select: { id: true } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return 'idle';
      throw e;
    }
    const conversation = await this.whatsapp.ensureConversation(organizationId, { phone, key, name: next.name, memberId: next.memberId, leadId: next.leadId });
    const first = (await this.prisma.waMessage.count({ where: { conversationId: conversation.id, automationKey: { not: null }, status: { not: 'FAILED' } } })) === 0;
    const text = renderTemplate(configs.get(next.key)!.template, next.values) + (first ? `\n\nPara não receber mais avisos, responda PARAR.` : '');
    const { minGapSeconds, maxGapSeconds } = AUTOMATION_LIMITS;
    this.nextAt.set(organizationId, now.getTime() + (minGapSeconds + Math.random() * (maxGapSeconds - minGapSeconds)) * 1000);
    try {
      await this.whatsapp.send(organizationId, conversation.id, text, { automationKey: next.key });
      await this.prisma.waAutomationSend.update({ where: { id: claim.id }, data: { ok: true } });
      return 'sent';
    } catch (e) {
      // Caiu a conexão: desfaz a marca para tentar quando voltar. Número sem WhatsApp não tenta de novo.
      if (e instanceof WaSendError && e.code === 'disconnected') await this.prisma.waAutomationSend.delete({ where: { id: claim.id } });
      else await this.prisma.waAutomationSend.update({ where: { id: claim.id }, data: { error: e instanceof Error ? e.message.slice(0, 300) : 'Falhou' } });
      return 'failed';
    }
  }
}
