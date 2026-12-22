import { createHash } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  ContractModelResponseSchema, MemberContractSchema, renderTemplate, SaveContractModelSchema, PaperContractSchema, SignMemberContractSchema,
  type ContractModelResponse, type ContractVariable, type MemberContract,
} from '@shapeiro/contracts';
import type { z } from 'zod';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { ageOn, businessDateOf, dateColumnToBusinessDate } from '../../common/utils/business-time';
import { PrismaService } from '../../prisma/prisma.service';
import { pickCurrentSubscription } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { BusinessRulesService } from '../business-rules/business-rules.service';
import type { MutationMeta } from '../members/members.service';

const MODEL_SLUG = 'contrato-de-adesao';
const PENDING_LIST = 100;
const LIVE = ['ACTIVE', 'PAST_DUE', 'FROZEN'] as const;
const CYCLE_TEXT = {
  DAILY: 'por dia', WEEKLY: 'por semana', MONTHLY: 'por mês', QUARTERLY: 'por trimestre', SEMIANNUAL: 'por semestre', ANNUAL: 'por ano',
  ONE_TIME: 'em pagamento único', CREDITS: 'pelo pacote de aulas',
} as const;
const EMPTY = 'não informado';

const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\s/g, ' ');
const br = (date: string) => date.split('-').reverse().join('/');
const mask = (digits: string, groups: readonly number[], marks: readonly string[]) => {
  let at = 0;
  return groups.map((size, i) => { const part = digits.slice(at, at + size); at += size; return part + (marks[i] ?? ''); }).join('');
};
const cpfText = (value: string | null | undefined) => {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length === 11 ? mask(digits, [3, 3, 3, 2], ['.', '.', '-']) : null;
};
const cnpjText = (value: string | null | undefined) => {
  const clean = (value ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  return clean.length === 14 ? mask(clean, [2, 3, 3, 4, 2], ['.', '.', '/', '-']) : cpfText(value) ?? (clean ? value!.trim() : null);
};
const hashOf = (title: string, body: string) => createHash('sha256').update(`${title}\n\n${body}`).digest('hex');
const conflict = (message: string, code: string) => new ApiException(HttpStatus.CONFLICT, 'CONFLICT', message, [{ field: 'contract', code, message }]);

const MEMBER_SELECT = {
  id: true, fullName: true, documentNumber: true, birthDate: true, addressLine1: true, addressLine2: true, neighborhood: true, city: true, state: true,
  holderMemberId: true, legalGuardianName: true, legalGuardianDocumentNumber: true,
  legalGuardianMember: { select: { fullName: true, documentNumber: true } },
  subscriptions: {
    where: { deletedAt: null, status: { in: [...LIVE] } },
    include: { plan: { select: { name: true, billingCycle: true } }, contracts: { where: { deletedAt: null, signedAt: { not: null } }, select: { id: true }, take: 1 } },
  },
  contracts: {
    where: { deletedAt: null, signedAt: { not: null } }, orderBy: [{ signedAt: 'desc' }, { id: 'desc' }],
    include: { subscription: { select: { plan: { select: { name: true } } } } },
  },
} satisfies Prisma.MemberSelect;
type MemberRow = Prisma.MemberGetPayload<{ select: typeof MEMBER_SELECT }>;
type SubscriptionRow = MemberRow['subscriptions'][number];
type SignInput = z.output<typeof SignMemberContractSchema>;

/** Plano que ainda vale: o que não renova sozinho acaba na data, mesmo antes de a situação mudar no banco. */
const stillRunning = (s: { autoRenew: boolean; currentPeriodEnd: Date | null }, now: Date) =>
  s.autoRenew || !s.currentPeriodEnd || s.currentPeriodEnd.getTime() >= now.getTime();

@Injectable()
export class ContractsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: BusinessRulesService,
    private readonly audit: AuditService,
  ) {}

  private activeModel(organizationId: string, db: Pick<Prisma.TransactionClient, 'contractTemplate'> = this.prisma) {
    return db.contractTemplate.findFirst({
      where: { organizationId, slug: MODEL_SLUG, isActive: true, deletedAt: null }, orderBy: { version: 'desc' },
    });
  }

  // --- Academia: o texto -----------------------------------------------------------------------

  async model(organizationId: string): Promise<ContractModelResponse> {
    const now = new Date();
    const live: Prisma.SubscriptionWhereInput = {
      organizationId, deletedAt: null, status: { in: [...LIVE] }, member: { deletedAt: null }, plan: { billingCycle: { not: 'DAILY' } },
      OR: [{ autoRenew: true }, { currentPeriodEnd: null }, { currentPeriodEnd: { gte: now } }],
    };
    const unsigned: Prisma.SubscriptionWhereInput = { ...live, contracts: { none: { deletedAt: null, signedAt: { not: null } } } };
    const [model, rules, total, missing, pending] = await Promise.all([
      this.activeModel(organizationId), this.rules.resolve(organizationId),
      this.prisma.subscription.count({ where: live }), this.prisma.subscription.count({ where: unsigned }),
      this.prisma.subscription.findMany({
        where: unsigned, orderBy: [{ member: { fullName: 'asc' } }, { id: 'asc' }], take: PENDING_LIST,
        select: { plan: { select: { name: true } }, member: { select: { id: true, fullName: true, socialName: true, appAccount: { select: { id: true } } } } },
      }),
    ]);
    return ContractModelResponseSchema.parse({
      model: model ? { id: model.id, version: model.version, title: model.name, body: model.bodyMarkdown, updatedAt: model.createdAt.toISOString() } : null,
      required: rules.requireSignedContract, total, signed: total - missing,
      pending: pending.map((s) => ({ memberId: s.member.id, name: s.member.socialName || s.member.fullName, planName: s.plan.name, hasApp: Boolean(s.member.appAccount) })),
    });
  }

  /** Cada mudança vira uma versão nova. Quem já assinou continua com o texto que assinou. */
  async saveModel(organizationId: string, user: AuthenticatedUser, input: z.output<typeof SaveContractModelSchema>, meta: MutationMeta): Promise<ContractModelResponse> {
    const saved = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId} FOR UPDATE`;
      const current = await this.activeModel(organizationId, tx);
      if (current && current.name === input.title && current.bodyMarkdown === input.body) return null;
      const last = await tx.contractTemplate.aggregate({ where: { organizationId, slug: MODEL_SLUG }, _max: { version: true } });
      await tx.contractTemplate.updateMany({ where: { organizationId, slug: MODEL_SLUG, isActive: true }, data: { isActive: false, isDefault: false } });
      return tx.contractTemplate.create({ data: {
        organizationId, name: input.title, slug: MODEL_SLUG, version: (last._max.version ?? 0) + 1, bodyMarkdown: input.body, isDefault: true, isActive: true,
      } });
    });
    if (saved) {
      await this.audit.record({ organizationId, actorUserId: user.userId, action: 'contract.model_saved', resourceType: 'contract_template', resourceId: saved.id,
        metadata: { version: saved.version }, ...meta });
    }
    return this.model(organizationId);
  }

  async removeModel(organizationId: string, user: AuthenticatedUser, meta: MutationMeta): Promise<ContractModelResponse> {
    if ((await this.rules.resolve(organizationId)).requireSignedContract) {
      throw conflict('A regra "Exigir contrato assinado para entrar" está ligada. Desligue a regra antes de parar de usar o contrato.', 'contract_required');
    }
    const removed = await this.prisma.contractTemplate.updateMany({ where: { organizationId, slug: MODEL_SLUG, isActive: true }, data: { isActive: false, isDefault: false } });
    if (removed.count) await this.audit.record({ organizationId, actorUserId: user.userId, action: 'contract.model_removed', resourceType: 'contract_template', ...meta });
    return this.model(organizationId);
  }

  // --- Aluno -----------------------------------------------------------------------------------

  private async load(organizationId: string, memberId: string, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const now = new Date();
    const [member, model, rules, org] = await Promise.all([
      db.member.findFirst({ where: { organizationId, id: memberId, deletedAt: null }, select: MEMBER_SELECT }),
      this.activeModel(organizationId, db), this.rules.resolve(organizationId, null, db),
      db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: {
        name: true, brandName: true, legalName: true, document: true, timezone: true,
        units: { where: { deletedAt: null, isActive: true }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }], take: 1, select: { city: true, state: true } },
      } }),
    ]);
    if (!member) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Aluno não encontrado.');
    const running = member.subscriptions.filter((s) => stillRunning(s, now));
    const subscription = running.length ? pickCurrentSubscription(running, now) as SubscriptionRow : null;
    const today = businessDateOf(now, org.timezone);
    const minor = Boolean(member.birthDate) && ageOn(dateColumnToBusinessDate(member.birthDate!), today) < rules.minorAgeYears;
    const status = subscription
      ? subscription.contracts.length ? 'SIGNED' as const : subscription.plan.billingCycle === 'DAILY' ? 'DAILY' as const : model ? 'PENDING' as const : 'NONE' as const
      : member.holderMemberId ? 'HOLDER' as const : 'NONE' as const;
    return { now, today, member, model, rules, org, subscription, minor, status };
  }

  private render(ctx: Awaited<ReturnType<ContractsService['load']>>): { title: string; body: string; hash: string } {
    const { member, org, today } = ctx;
    const sub = ctx.subscription!;
    const enrollment = Math.max(0, sub.enrollmentFeeCents - sub.enrollmentFeeDiscountCents);
    const day = (d: Date | null) => (d ? br(businessDateOf(d, org.timezone)) : null);
    const unit = org.units[0];
    const values: Record<ContractVariable, string> = {
      aluno: member.fullName,
      cpf: cpfText(member.documentNumber) ?? EMPTY,
      nascimento: member.birthDate ? br(dateColumnToBusinessDate(member.birthDate)) : EMPTY,
      endereco: [member.addressLine1, member.addressLine2, member.neighborhood, [member.city, member.state].filter(Boolean).join('/')].filter(Boolean).join(', ') || EMPTY,
      plano: sub.plan.name,
      valor: `${money(sub.finalPriceCents)} ${CYCLE_TEXT[sub.plan.billingCycle]}`,
      matricula: enrollment > 0 ? money(enrollment) : 'sem taxa',
      inicio: day(sub.startsAt)!,
      vencimento: day(sub.currentPeriodEnd) ?? 'sem data definida',
      renovacao: sub.autoRenew ? 'O plano se renova sozinho ao fim de cada período, até o pedido de cancelamento.' : 'O plano termina nessa data e não se renova sozinho.',
      academia: org.legalName || org.brandName || org.name,
      cnpj: cnpjText(org.document) ?? EMPTY,
      cidade: [unit?.city, unit?.state].filter(Boolean).join('/') || EMPTY,
      data: br(today),
    };
    const title = ctx.model!.name;
    const body = renderTemplate(ctx.model!.bodyMarkdown, values);
    return { title, body, hash: hashOf(title, body) };
  }

  async forMember(organizationId: string, memberId: string): Promise<MemberContract> {
    const ctx = await this.load(organizationId, memberId);
    const guardian = ctx.member.legalGuardianMember?.fullName ?? ctx.member.legalGuardianName ?? null;
    return MemberContractSchema.parse({
      status: ctx.status, required: ctx.rules.requireSignedContract,
      pending: ctx.status === 'PENDING' ? {
        ...this.render(ctx), signerName: ctx.member.fullName,
        needsDocument: !ctx.minor && !cpfText(ctx.member.documentNumber), needsGuardian: ctx.minor, guardianName: ctx.minor ? guardian : null,
      } : null,
      signed: ctx.member.contracts.map((c) => ({
        id: c.id, title: c.title, body: c.renderedBody, hash: c.contentHashSha256, planName: c.subscription?.plan.name ?? null, signedAt: c.signedAt!.toISOString(),
        method: c.signatureMethod ?? 'IN_PERSON_PAPER', signedByName: c.signedByName, signedByDocument: c.signedByDocument,
        current: Boolean(ctx.subscription) && c.subscriptionId === ctx.subscription!.id,
      })),
    });
  }

  /** Para o aviso no início do app, sem montar o texto. */
  async pendingFor(organizationId: string, memberId: string): Promise<{ required: boolean } | null> {
    const ctx = await this.load(organizationId, memberId);
    return ctx.status === 'PENDING' ? { required: ctx.rules.requireSignedContract } : null;
  }

  /**
   * Aceite no app. O servidor monta o texto de novo e compara com o que o aluno leu: se o plano ou o
   * modelo mudou no meio do caminho, ele precisa ler outra vez. Tocar duas vezes não cria dois contratos.
   */
  async sign(organizationId: string, memberId: string, input: SignInput, meta: MutationMeta): Promise<MemberContract> {
    const created = await this.create(organizationId, memberId, (ctx, rendered) => {
      if (rendered.hash !== input.hash) throw conflict('O contrato mudou depois que você abriu. Leia de novo antes de aceitar.', 'contract_changed');
      const need = (field: string, message: string) => new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', message, [{ field, code: 'required', message }]);
      if (ctx.minor) {
        if (!input.guardianName) throw need('guardianName', 'Escreva o nome completo do responsável legal.');
        if (!input.guardianDocument) throw need('guardianDocument', 'Informe o CPF do responsável legal.');
        if (input.guardianDocument === (ctx.member.documentNumber ?? '').replace(/\D/g, '')) throw need('guardianDocument', 'Este é o CPF do aluno. Informe o do responsável legal.');
        return { method: 'DIGITAL_ACCEPTANCE', name: input.guardianName, document: input.guardianDocument };
      }
      const document = cpfText(ctx.member.documentNumber) ? ctx.member.documentNumber!.replace(/\D/g, '') : input.document;
      if (!document) throw need('document', 'Informe o seu CPF.');
      return { method: 'DIGITAL_ACCEPTANCE', name: ctx.member.fullName, document };
    }, meta);
    if (created) {
      await this.audit.record({ organizationId, actorUserId: null, action: 'contract.signed', resourceType: 'contract', resourceId: created.id,
        metadata: { memberId, hash: created.contentHashSha256 }, ...meta });
    }
    return this.forMember(organizationId, memberId);
  }

  /** Recepção: o aluno assinou a via impressa, que fica guardada na academia. */
  async registerPaper(organizationId: string, user: AuthenticatedUser, memberId: string, input: z.output<typeof PaperContractSchema>, meta: MutationMeta): Promise<MemberContract> {
    const created = await this.create(organizationId, memberId, () => ({ method: 'IN_PERSON_PAPER', name: input.signedByName, document: input.signedByDocument ?? null }), null);
    if (created) {
      await this.audit.record({ organizationId, actorUserId: user.userId, action: 'contract.paper_registered', resourceType: 'contract', resourceId: created.id,
        metadata: { memberId }, ...meta });
    }
    return this.forMember(organizationId, memberId);
  }

  private async create(organizationId: string, memberId: string,
    signer: (ctx: Awaited<ReturnType<ContractsService['load']>>, rendered: { title: string; body: string; hash: string }) => { method: 'DIGITAL_ACCEPTANCE' | 'IN_PERSON_PAPER'; name: string; document: string | null },
    device: MutationMeta | null) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM members WHERE organization_id = ${organizationId} AND id = ${memberId} FOR UPDATE`;
      const ctx = await this.load(organizationId, memberId, tx);
      if (ctx.status === 'SIGNED') return null;
      if (ctx.status !== 'PENDING') throw conflict('Não há contrato para assinar agora.', 'nothing_to_sign');
      const rendered = this.render(ctx);
      const who = signer(ctx, rendered);
      const sub = ctx.subscription!;
      return tx.contract.create({ data: {
        organizationId, unitId: sub.unitId, memberId, subscriptionId: sub.id, templateId: ctx.model!.id, title: rendered.title, renderedBody: rendered.body,
        contentHashSha256: rendered.hash, status: 'SIGNED', effectiveFrom: sub.startsAt, effectiveUntil: sub.endsAt, signedAt: ctx.now, signatureMethod: who.method,
        signedByName: who.name, signedByDocument: who.document, signedIpAddress: device?.ipAddress ?? null, signedUserAgent: device?.userAgent?.slice(0, 500) ?? null,
      } });
    });
  }

  /** Marcou "assinado no papel" por engano. Aceite feito pelo aluno no app não se desfaz aqui. */
  async undoPaper(organizationId: string, user: AuthenticatedUser, contractId: string, meta: MutationMeta): Promise<MemberContract> {
    const contract = await this.prisma.contract.findFirst({ where: { organizationId, id: contractId, deletedAt: null, signedAt: { not: null } } });
    if (!contract) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Contrato não encontrado.');
    if (contract.signatureMethod !== 'IN_PERSON_PAPER') throw conflict('Só dá para desfazer contrato marcado como assinado no papel.', 'not_paper');
    await this.prisma.contract.update({ where: { id: contract.id }, data: { deletedAt: new Date(), status: 'CANCELED' } });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'contract.paper_undone', resourceType: 'contract', resourceId: contract.id,
      metadata: { memberId: contract.memberId }, ...meta });
    return this.forMember(organizationId, contract.memberId);
  }
}
