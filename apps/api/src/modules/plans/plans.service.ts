import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PlanSchema, type CreatePlanInput, type Plan, type PlanListResponse, type UpdatePlanInput } from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { MutationMeta } from '../members/members.service';

const INCLUDE = { planModalities: { select: { modalityId: true } } } as const;
type PlanRow = Prisma.PlanGetPayload<{ include: typeof INCLUDE }>;

export function serializePlan(p: PlanRow): Plan {
  return PlanSchema.parse({
    id: p.id, organizationId: p.organizationId, unitId: p.unitId, name: p.name, slug: p.slug, code: p.code,
    description: p.description, billingCycle: p.billingCycle, durationDays: p.durationDays, priceCents: p.priceCents,
    enrollmentFeeCents: p.enrollmentFeeCents, currency: p.currency, weeklyCheckInLimit: p.weeklyCheckInLimit,
    creditAllowance: p.creditAllowance, maxDependents: p.maxDependents, allUnitsAccess: p.allUnitsAccess,
    autoRenew: p.autoRenew, freezeMaxDays: p.freezeMaxDays, gracePeriodDays: p.gracePeriodDays, isPublic: p.isPublic,
    isActive: p.isActive, sortOrder: p.sortOrder, modalityIds: p.planModalities.map((m) => m.modalityId),
    createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
  });
}

@Injectable()
export class PlansService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Com unitId, só os planos vendidos naquela unidade (plano sem unidade vale para todas, §12). */
  async list(organizationId: string, opts: { unitId?: string; includeInactive?: boolean }): Promise<PlanListResponse> {
    const rows = await this.prisma.plan.findMany({
      where: {
        organizationId, deletedAt: null,
        ...(opts.includeInactive ? {} : { isActive: true }),
        ...(opts.unitId ? { OR: [{ unitId: null }, { unitId: opts.unitId }] } : {}),
      },
      include: INCLUDE, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return { items: rows.map(serializePlan) };
  }

  private async assertRefs(organizationId: string, unitId?: string | null, modalityIds?: string[]) {
    if (unitId) {
      const unit = await this.prisma.unit.findFirst({ where: { organizationId, id: unitId, deletedAt: null }, select: { id: true } });
      if (!unit) throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Unidade inválida.',
        [{ field: 'unitId', code: 'invalid_unit', message: 'Unidade não encontrada.' }]);
    }
    if (modalityIds?.length) {
      const found = await this.prisma.modality.count({ where: { organizationId, id: { in: modalityIds }, deletedAt: null } });
      if (found !== new Set(modalityIds).size) throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR',
        'Modalidade inválida.', [{ field: 'modalityIds', code: 'invalid_modality', message: 'Modalidade não encontrada.' }]);
    }
  }

  private conflict(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Já existe um plano com este identificador (slug).',
        [{ field: 'slug', code: 'unique_violation', message: 'Slug já utilizado.' }]);
    }
    throw error;
  }

  async create(organizationId: string, user: AuthenticatedUser, input: CreatePlanInput, meta: MutationMeta): Promise<Plan> {
    await this.assertRefs(organizationId, input.unitId, input.modalityIds);
    const { modalityIds, ...data } = { ...input, ...oneDayRules(input.billingCycle) };
    // Plano e modalidades em dois passos na mesma transação: o create aninhado com organizationId
    // explícito é recusado pelo Prisma (a chave composta da relação já carrega a organização).
    const row = await this.prisma.$transaction(async (tx) => {
      const plan = await tx.plan.create({ data: { ...data, organizationId } as Prisma.PlanUncheckedCreateInput });
      if (modalityIds?.length) {
        await tx.planModality.createMany({ data: [...new Set(modalityIds)].map((modalityId) => ({ organizationId, planId: plan.id, modalityId })) });
      }
      return tx.plan.findUniqueOrThrow({ where: { id: plan.id }, include: INCLUDE });
    }).catch((e) => this.conflict(e));
    await this.audit.record({ organizationId, unitId: row.unitId, actorUserId: user.userId, action: 'plan.created',
      resourceType: 'plan', resourceId: row.id, ...meta });
    return serializePlan(row);
  }

  async update(organizationId: string, user: AuthenticatedUser, planId: string, input: UpdatePlanInput, meta: MutationMeta): Promise<Plan> {
    const current = await this.prisma.plan.findFirst({ where: { organizationId, id: planId, deletedAt: null } });
    if (!current) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Plano não encontrado.');
    await this.assertRefs(organizationId, input.unitId, input.modalityIds);
    const { modalityIds, ...data } = { ...input, ...oneDayRules(input.billingCycle ?? current.billingCycle) };
    // O preço vendido fica congelado em cada assinatura: mudar o plano não altera quem já comprou (§5)
    const row = await this.prisma.$transaction(async (tx) => {
      if (modalityIds) {
        await tx.planModality.deleteMany({ where: { organizationId, planId } });
        if (modalityIds.length) {
          await tx.planModality.createMany({ data: [...new Set(modalityIds)].map((modalityId) => ({ organizationId, planId, modalityId })) });
        }
      }
      return tx.plan.update({ where: { id: planId }, data: data as Prisma.PlanUncheckedUpdateInput, include: INCLUDE });
    }).catch((e) => this.conflict(e));
    await this.audit.record({ organizationId, unitId: row.unitId, actorUserId: user.userId, action: 'plan.updated',
      resourceType: 'plan', resourceId: row.id, metadata: { fields: Object.keys(input) }, ...meta });
    return serializePlan(row);
  }

  async remove(organizationId: string, user: AuthenticatedUser, planId: string, meta: MutationMeta): Promise<void> {
    const current = await this.prisma.plan.findFirst({ where: { organizationId, id: planId, deletedAt: null } });
    if (!current) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Plano não encontrado.');
    // Remoção lógica: assinaturas existentes continuam apontando para o plano
    await this.prisma.plan.update({ where: { id: planId }, data: { isActive: false, deletedAt: new Date() } });
    await this.audit.record({ organizationId, unitId: current.unitId, actorUserId: user.userId, action: 'plan.deleted',
      resourceType: 'plan', resourceId: planId, ...meta });
  }
}

/** Diária vale só o dia da compra: não renova sozinha, não congela e não leva dependente. */
function oneDayRules(cycle: string | undefined): Partial<CreatePlanInput> {
  return cycle === 'DAILY' ? { autoRenew: false, freezeMaxDays: 0, maxDependents: 0, durationDays: null } : {};
}
