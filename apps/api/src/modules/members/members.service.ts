import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type Member as MemberRow } from '@prisma/client';
import {
  MemberSchema, type BusinessRuleValues, type CreateMemberInput, type Member, type MemberDetail,
  type MemberDisplayStatus, type MemberDuplicateCheckInput, type MemberDuplicateResponse, type MemberListResponse, type UpdateMemberInput, MannequinLookSchema, type MannequinLook
} from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import { ageOn, businessDateOf, businessDateToDateColumn, dateColumnToBusinessDate } from '../../common/utils/business-time';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService, pickCurrentSubscription } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { BusinessRulesService } from '../business-rules/business-rules.service';
import { serializeSubscription } from '../subscriptions/subscription.serializer';

export interface MutationMeta { requestId?: string; ipAddress?: string; userAgent?: string }

export const digitsOnly = (value: string | null | undefined): string => (value ?? '').replace(/\D/g, '');

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function serializeMember(row: MemberRow): Member {
  return MemberSchema.parse({
    id: row.id, organizationId: row.organizationId, primaryUnitId: row.primaryUnitId, userId: row.userId,
    registrationCode: row.registrationCode, fullName: row.fullName, socialName: row.socialName, email: row.email,
    phone: row.phone, documentNumber: row.documentNumber, holderMemberId: row.holderMemberId,
    legalGuardianMemberId: row.legalGuardianMemberId, legalGuardianName: row.legalGuardianName,
    legalGuardianDocumentNumber: row.legalGuardianDocumentNumber, legalGuardianPhone: row.legalGuardianPhone,
    blockedReason: row.blockedReason, birthDate: row.birthDate ? dateColumnToBusinessDate(row.birthDate) : null,
    gender: row.gender, avatarUrl: row.avatarUrl, status: row.status, addressLine1: row.addressLine1,
    addressLine2: row.addressLine2, neighborhood: row.neighborhood, city: row.city, state: row.state,
    postalCode: row.postalCode, country: row.country, emergencyContactName: row.emergencyContactName,
    emergencyContactPhone: row.emergencyContactPhone, emergencyContactRelation: row.emergencyContactRelation,
    healthNotes: row.healthNotes, lgpdConsentAt: iso(row.lgpdConsentAt), lgpdConsentVersion: row.lgpdConsentVersion,
    lgpdConsentIp: row.lgpdConsentIp, healthDataConsentAt: iso(row.healthDataConsentAt),
    marketingOptIn: row.marketingOptIn, notes: row.notes,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  });
}

const FIELD_LABELS: Record<string, string> = {
  fullName: 'nome', phone: 'telefone', email: 'e-mail', documentNumber: 'CPF', birthDate: 'data de nascimento',
};

function cleanText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: BusinessRulesService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  private notFound(): never {
    throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Aluno não encontrado.');
  }

  async list(organizationId: string, query: { q?: string; page: number; pageSize: number; status?: MemberDisplayStatus }): Promise<MemberListResponse> {
    const q = query.q?.trim();
    const digits = digitsOnly(q);
    const where: Prisma.MemberWhereInput = { organizationId, deletedAt: null };
    if (q) {
      where.OR = [
        { fullName: { contains: q, mode: 'insensitive' } },
        { socialName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        ...(digits.length >= 3 ? [{ documentNumber: { contains: digits } }, { phone: { contains: digits } }] : []),
      ];
    }
    // A situação é calculada (plano, vencimento, tolerância...), não é coluna: calcula para todos os
    // alunos da busca, conta por situação e só então filtra e pagina. Academia única: cabe na memória.
    const ids = (await this.prisma.member.findMany({ where, orderBy: [{ fullName: 'asc' }, { id: 'asc' }], select: { id: true } })).map((r) => r.id);
    const summaries = await this.access.summarize(organizationId, ids);
    const statusOf = (id: string): MemberDisplayStatus => summaries.get(id)?.status ?? 'NO_PLAN';
    const counts: Partial<Record<MemberDisplayStatus, number>> = {};
    for (const id of ids) counts[statusOf(id)] = (counts[statusOf(id)] ?? 0) + 1;
    const matching = query.status ? ids.filter((id) => statusOf(id) === query.status) : ids;
    const pageIds = matching.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
    const byId = new Map((await this.prisma.member.findMany({ where: { organizationId, id: { in: pageIds } } })).map((r) => [r.id, r]));
    const rows = pageIds.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
    return {
      page: query.page, pageSize: query.pageSize, total: matching.length, counts,
      items: rows.map((r) => {
        const m = serializeMember(r);
        return {
          id: m.id, fullName: m.fullName, socialName: m.socialName, email: m.email, phone: m.phone,
          documentNumber: m.documentNumber, birthDate: m.birthDate, primaryUnitId: m.primaryUnitId,
          holderMemberId: m.holderMemberId, createdAt: m.createdAt,
          access: summaries.get(r.id) ?? { status: 'NO_PLAN', reason: 'Aluno sem plano.', allowed: false, subscriptionId: null, planName: null, dueDate: null },
        };
      }),
    };
  }

  /** §13: procura por CPF, telefone e e-mail antes de criar (a tela pergunta "já existe?"). */
  async findDuplicates(organizationId: string, input: MemberDuplicateCheckInput): Promise<MemberDuplicateResponse> {
    const doc = digitsOnly(input.documentNumber);
    const phone = digitsOnly(input.phone);
    const email = input.email?.trim().toLowerCase() ?? '';
    if (!doc && phone.length < 8 && !email) return { items: [] };
    const exclude = input.excludeMemberId ?? '';
    const rows = await this.prisma.$queryRaw<{ id: string; full_name: string; doc_match: boolean; phone_match: boolean; email_match: boolean }[]>`
      SELECT id, full_name,
        (${doc} <> '' AND regexp_replace(coalesce(document_number, ''), '[^0-9]', '', 'g') = ${doc}) AS doc_match,
        (length(${phone}) >= 8 AND right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 8) = right(${phone}, 8)) AS phone_match,
        (${email} <> '' AND lower(coalesce(email, '')) = ${email}) AS email_match
      FROM members
      WHERE organization_id = ${organizationId} AND deleted_at IS NULL AND id <> ${exclude}
        AND (
          (${doc} <> '' AND regexp_replace(coalesce(document_number, ''), '[^0-9]', '', 'g') = ${doc})
          OR (length(${phone}) >= 8 AND right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 8) = right(${phone}, 8))
          OR (${email} <> '' AND lower(coalesce(email, '')) = ${email})
        )
      ORDER BY full_name LIMIT 10`;
    return {
      items: rows.map((r) => ({
        id: r.id, fullName: r.full_name,
        matchedOn: [
          ...(r.doc_match ? ['documentNumber' as const] : []),
          ...(r.phone_match ? ['phone' as const] : []),
          ...(r.email_match ? ['email' as const] : []),
        ],
      })),
    };
  }

  async detail(organizationId: string, memberId: string): Promise<MemberDetail> {
    const row = await this.prisma.member.findFirst({ where: { organizationId, id: memberId, deletedAt: null } });
    if (!row) this.notFound();
    const [summary, subs, holder, dependents] = await Promise.all([
      this.access.summarize(organizationId, [memberId]),
      this.prisma.subscription.findMany({
        where: { organizationId, memberId, deletedAt: null },
        include: { plan: { select: { name: true, planModalities: { select: { modality: { select: { category: true } } } } } } },
        orderBy: [{ createdAt: 'desc' }],
      }),
      row.holderMemberId
        ? this.prisma.member.findFirst({ where: { organizationId, id: row.holderMemberId }, select: { id: true, fullName: true } })
        : Promise.resolve(null),
      this.prisma.member.findMany({
        where: { organizationId, holderMemberId: memberId, deletedAt: null },
        select: { id: true, fullName: true }, orderBy: { createdAt: 'asc' },
      }),
    ]);
    return {
      member: serializeMember(row),
      access: summary.get(memberId)!,
      subscriptions: subs.map(({ plan, ...s }) => ({
        ...serializeSubscription(s), planName: plan.name,
        modalityCategories: [...new Set(plan.planModalities.map((pm) => pm.modality.category))],
      })),
      holder, dependents,
      mannequinLook: parseLook(row.mannequinLook),
    };
  }

  private async assertUnitAllowed(organizationId: string, user: AuthenticatedUser, unitId: string | null | undefined) {
    if (!unitId) return;
    const unit = await this.prisma.unit.findFirst({ where: { organizationId, id: unitId, deletedAt: null }, select: { id: true } });
    if (!unit || (!user.allUnitsAccess && !user.accessibleUnitIds.includes(unitId))) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Unidade inválida.',
        [{ field: 'primaryUnitId', code: 'invalid_unit', message: 'Unidade não encontrada ou sem acesso.' }]);
    }
  }

  /** Regras de cadastro (§13, §14) aplicadas ao estado final do aluno. */
  private async validate(organizationId: string, memberId: string | null, data: {
    fullName: string; phone: string | null; email: string | null; documentNumber: string | null;
    birthDate: string | null; holderMemberId: string | null; legalGuardianMemberId: string | null;
    legalGuardianName: string | null; holderChanged: boolean;
  }, rules: BusinessRuleValues) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    const today = businessDateOf(new Date(), org?.timezone ?? 'America/Sao_Paulo');
    const missing = rules.requiredMemberFields.filter((field) => !data[field]);
    if (missing.length > 0) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR',
        `Campos obrigatórios: ${missing.map((f) => FIELD_LABELS[f] ?? f).join(', ')}.`,
        missing.map((field) => ({ field, code: 'required', message: 'Campo obrigatório nesta academia.' })));
    }
    const doc = digitsOnly(data.documentNumber);
    if (data.documentNumber && doc.length !== 11) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'CPF deve ter 11 dígitos.',
        [{ field: 'documentNumber', code: 'invalid_cpf', message: 'CPF inválido.' }]);
    }
    if (doc) {
      const dup = await this.findDuplicates(organizationId, { documentNumber: doc, excludeMemberId: memberId ?? undefined });
      const same = dup.items.find((d) => d.matchedOn.includes('documentNumber'));
      if (same) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', `Já existe um aluno com este CPF: ${same.fullName}.`,
          [{ field: 'documentNumber', code: 'duplicate_cpf', message: `CPF já cadastrado para ${same.fullName}.` }]);
      }
    }
    if (data.holderMemberId) {
      if (data.holderMemberId === memberId) {
        throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'O aluno não pode ser titular de si mesmo.',
          [{ field: 'holderMemberId', code: 'self_holder', message: 'Titular inválido.' }]);
      }
      const holder = await this.prisma.member.findFirst({
        where: { organizationId, id: data.holderMemberId, deletedAt: null }, select: { id: true, holderMemberId: true },
      });
      if (!holder || holder.holderMemberId) {
        throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Titular não encontrado ou é dependente de outro aluno.',
          [{ field: 'holderMemberId', code: 'invalid_holder', message: 'Titular inválido.' }]);
      }
      if (memberId) {
        const ownDependents = await this.prisma.member.count({ where: { organizationId, holderMemberId: memberId, deletedAt: null } });
        if (ownDependents > 0) {
          throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Este aluno já é titular de outros dependentes.',
            [{ field: 'holderMemberId', code: 'holder_has_dependents', message: 'Titular não pode virar dependente.' }]);
        }
      }
      if (data.holderChanged && rules.dependentsUseHolderPlan) {
        const holderSubs = await this.prisma.subscription.findMany({
          where: { organizationId, memberId: holder.id, deletedAt: null },
          include: { plan: { select: { maxDependents: true, name: true } } },
        });
        const current = pickCurrentSubscription(holderSubs, new Date());
        const count = await this.prisma.member.count({ where: { organizationId, holderMemberId: holder.id, deletedAt: null } });
        const limit = current?.plan.maxDependents ?? 0;
        if (count >= limit) {
          throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT',
            current
              ? `O plano ${current.plan.name} do titular permite ${limit} dependente(s), e o limite já foi atingido.`
              : 'O titular não tem plano que aceite dependentes.',
            [{ field: 'holderMemberId', code: 'dependents_limit', message: `Limite: ${limit}.` }]);
        }
      }
    }
    if (data.legalGuardianMemberId) {
      const guardian = await this.prisma.member.findFirst({
        where: { organizationId, id: data.legalGuardianMemberId, deletedAt: null }, select: { id: true },
      });
      if (!guardian || guardian.id === memberId) {
        throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Responsável legal inválido.',
          [{ field: 'legalGuardianMemberId', code: 'invalid_guardian', message: 'Responsável não encontrado.' }]);
      }
    }
    if (data.birthDate && rules.requireGuardianForMinors) {
      const age = ageOn(data.birthDate, today);
      if (age < rules.minorAgeYears && !data.legalGuardianMemberId && !data.legalGuardianName) {
        throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR',
          `Menor de ${rules.minorAgeYears} anos precisa de responsável legal.`,
          [{ field: 'legalGuardianName', code: 'guardian_required', message: 'Informe o responsável legal.' }]);
      }
    }
  }

  private toData(input: CreateMemberInput | UpdateMemberInput) {
    const data: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (value === undefined) continue;
      data[key] = typeof value === 'string' ? cleanText(value) : value;
    }
    if (typeof data.email === 'string') data.email = data.email.toLowerCase();
    if ('birthDate' in data) data.birthDate = data.birthDate ? businessDateToDateColumn(String(data.birthDate)) : null;
    if ('userId' in data) delete data.userId; // vínculo com login do portal fica para a Fase 6
    return data;
  }

  async create(organizationId: string, user: AuthenticatedUser, input: CreateMemberInput, meta: MutationMeta): Promise<Member> {
    await this.assertUnitAllowed(organizationId, user, input.primaryUnitId);
    const rules = await this.rules.resolve(organizationId, input.primaryUnitId ?? null);
    const data = this.toData(input);
    await this.validate(organizationId, null, {
      fullName: String(data.fullName ?? ''), phone: (data.phone as string) ?? null, email: (data.email as string) ?? null,
      documentNumber: (data.documentNumber as string) ?? null, birthDate: input.birthDate ?? null,
      holderMemberId: (data.holderMemberId as string) ?? null, legalGuardianMemberId: (data.legalGuardianMemberId as string) ?? null,
      legalGuardianName: (data.legalGuardianName as string) ?? null, holderChanged: true,
    }, rules);
    let row: MemberRow;
    try {
      // Aluno recém-cadastrado nasce sem plano (status calculado), nunca "Ativo" (§3)
      row = await this.prisma.member.create({ data: { ...data, organizationId, status: 'INACTIVE' } as Prisma.MemberUncheckedCreateInput });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Já existe um aluno com este CPF ou código.');
      }
      throw error;
    }
    await this.audit.record({ organizationId, unitId: row.primaryUnitId, actorUserId: user.userId, action: 'member.created',
      resourceType: 'member', resourceId: row.id, ...meta });
    return serializeMember(row);
  }

  async update(organizationId: string, user: AuthenticatedUser, memberId: string, input: UpdateMemberInput, meta: MutationMeta): Promise<Member> {
    const current = await this.prisma.member.findFirst({ where: { organizationId, id: memberId, deletedAt: null } });
    if (!current) this.notFound();
    if (input.primaryUnitId !== undefined) await this.assertUnitAllowed(organizationId, user, input.primaryUnitId);
    const data = this.toData(input);
    const merged = { ...current, ...data } as MemberRow;
    const rules = await this.rules.resolve(organizationId, merged.primaryUnitId ?? null);
    await this.validate(organizationId, memberId, {
      fullName: merged.fullName, phone: merged.phone, email: merged.email, documentNumber: merged.documentNumber,
      birthDate: merged.birthDate ? dateColumnToBusinessDate(merged.birthDate) : null,
      holderMemberId: merged.holderMemberId, legalGuardianMemberId: merged.legalGuardianMemberId,
      legalGuardianName: merged.legalGuardianName, holderChanged: merged.holderMemberId !== current.holderMemberId,
    }, rules);
    let row: MemberRow;
    try {
      row = await this.prisma.member.update({ where: { id: memberId }, data: data as Prisma.MemberUncheckedUpdateInput });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Já existe um aluno com este CPF ou código.');
      }
      throw error;
    }
    await this.audit.record({ organizationId, unitId: row.primaryUnitId, actorUserId: user.userId, action: 'member.updated',
      resourceType: 'member', resourceId: row.id, metadata: { fields: Object.keys(data) }, ...meta });
    return serializeMember(row);
  }

  /** Bloqueio é a única mudança manual de status (§3), sempre com motivo. */
  async setBlock(organizationId: string, user: AuthenticatedUser, memberId: string, blocked: boolean, reason: string, meta: MutationMeta): Promise<Member> {
    const current = await this.prisma.member.findFirst({ where: { organizationId, id: memberId, deletedAt: null } });
    if (!current) this.notFound();
    const row = await this.prisma.member.update({
      where: { id: memberId },
      data: blocked ? { status: 'BLOCKED', blockedReason: reason } : { status: 'INACTIVE', blockedReason: null },
    });
    await this.audit.record({ organizationId, unitId: row.primaryUnitId, actorUserId: user.userId,
      action: blocked ? 'member.blocked' : 'member.unblocked', resourceType: 'member', resourceId: row.id,
      metadata: { reason }, ...meta });
    return serializeMember(row);
  }
}

/** Aparência salva do manequim; qualquer valor antigo ou inválido volta ao padrão (null). */
export function parseLook(value: unknown): MannequinLook | null {
  const parsed = MannequinLookSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
