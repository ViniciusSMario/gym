import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Unit, UnitListResponse, UnitSchema, UpdateUnitInput } from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { computeSingleUnitMode } from '../../common/utils/single-unit-mode';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

/** Envelope de GET /units definido em @shapeiro/contracts (UnitListResponseSchema). */
export type UnitsListResponse = UnitListResponse;

export interface UnitMutationMeta {
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

interface RawUnitRecord {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  code: string | null;
  email: string | null;
  phone: string | null;
  instagram: string | null;
  openingHours: string | null;
  timezone: string;
  addressLine1: string | null;
  addressLine2: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

function serializeUnit(raw: RawUnitRecord): Unit {
  return UnitSchema.parse({
    id: raw.id,
    organizationId: raw.organizationId,
    name: raw.name,
    slug: raw.slug,
    code: raw.code,
    email: raw.email,
    phone: raw.phone,
    instagram: raw.instagram,
    openingHours: raw.openingHours,
    timezone: raw.timezone,
    isDefault: raw.isDefault,
    isActive: raw.isActive,
    address: {
      addressLine1: raw.addressLine1,
      addressLine2: raw.addressLine2,
      neighborhood: raw.neighborhood,
      city: raw.city,
      state: raw.state,
      postalCode: raw.postalCode,
      country: raw.country,
    },
    createdAt: raw.createdAt.toISOString(),
    updatedAt: raw.updatedAt.toISOString(),
  });
}

type UnitsTx = Pick<Prisma.TransactionClient, '$queryRaw' | 'unit'>;

/**
 * Garante que a organização mantenha ao menos uma unidade ativa ao desativar/remover `unitId`.
 * Trava a linha da organização (SELECT ... FOR UPDATE) antes da contagem: desativações
 * concorrentes na mesma organização são serializadas e a segunda enxerga o commit da primeira.
 */
export async function assertAnotherActiveUnit(
  tx: UnitsTx,
  organizationId: string,
  unitId: string,
  options: { alreadyLocked?: boolean } = {},
): Promise<void> {
  if (!options.alreadyLocked) {
    await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId} FOR UPDATE`;
  }
  const remaining = await tx.unit.count({
    where: { organizationId, deletedAt: null, isActive: true, id: { not: unitId } },
  });
  if (remaining === 0) {
    throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT',
      'A organização precisa manter ao menos uma unidade ativa.');
  }
}

/** Serializa mudanças de ativa/principal na mesma organização (BUSINESS-RULES §2). */
async function lockOrganization(tx: UnitsTx, organizationId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId} FOR UPDATE`;
}

/**
 * Garante exatamente 1 unidade principal ativa (BUSINESS-RULES §2): se não houver principal
 * ativa, promove a unidade ativa mais antiga e limpa marcas de principal em unidades inativas.
 * Retorna o id da unidade promovida, ou null quando nada mudou.
 */
export async function ensureActiveDefaultUnit(
  tx: UnitsTx,
  organizationId: string,
): Promise<string | null> {
  const current = await tx.unit.findFirst({
    where: { organizationId, deletedAt: null, isActive: true, isDefault: true },
    select: { id: true },
  });
  if (current) {
    return null;
  }
  const oldest = await tx.unit.findFirst({
    where: { organizationId, deletedAt: null, isActive: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
  if (!oldest) {
    return null;
  }
  await tx.unit.updateMany({ where: { organizationId, isDefault: true }, data: { isDefault: false } });
  await tx.unit.update({
    where: { organizationId_id: { organizationId, id: oldest.id } },
    data: { isDefault: true },
  });
  return oldest.id;
}

@Injectable()
export class UnitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listUnits(
    organizationId: string,
    user: AuthenticatedUser,
  ): Promise<UnitsListResponse> {
    const allOrgUnits = await this.prisma.unit.findMany({
      where: {
        organizationId,
        deletedAt: null,
      },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });

    const singleUnitMode = computeSingleUnitMode(allOrgUnits);

    const visibleUnits = user.allUnitsAccess
      ? allOrgUnits
      : allOrgUnits.filter((unit) => user.accessibleUnitIds.includes(unit.id));

    return {
      items: visibleUnits.map((unit) => serializeUnit(unit)),
      singleUnitMode,
    };
  }

  async getUnit(organizationId: string, user: AuthenticatedUser, id: string): Promise<Unit> {
    const unit = await this.prisma.unit.findFirst({
      where: { organizationId, id, deletedAt: null },
    });
    if (!unit) {
      throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Unidade não encontrada.');
    }
    if (!user.allUnitsAccess && !user.accessibleUnitIds.includes(id)) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'UNIT_ACCESS_DENIED', 'Acesso à unidade negado.');
    }
    return serializeUnit(unit);
  }

  async updateUnit(
    organizationId: string,
    user: AuthenticatedUser,
    id: string,
    input: UpdateUnitInput,
    meta: UnitMutationMeta = {},
  ): Promise<Unit> {
    await this.getUnit(organizationId, user, id);
    const touchesDefaultOrActive = 'isActive' in input || 'isDefault' in input;
    const { updated, promotedUnitId } = await this.prisma.$transaction(async (tx) => {
      if (touchesDefaultOrActive) {
        await lockOrganization(tx, organizationId);
      }
      const current = await tx.unit.findFirst({
        where: { organizationId, id, deletedAt: null },
        select: { isActive: true, isDefault: true },
      });
      if (!current) {
        throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Unidade não encontrada.');
      }
      const nextActive = input.isActive ?? current.isActive;

      if (input.isDefault === true && !nextActive) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT',
          'Uma unidade inativa não pode ser a unidade principal.');
      }
      // Desmarcar a principal sem desativá-la deixaria a academia sem principal [§2]
      if (input.isDefault === false && current.isDefault && input.isActive !== false) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT',
          'A academia precisa de uma unidade principal. Marque outra unidade como principal em vez de desmarcar esta.',
          [{ field: 'isDefault', code: 'default_unit_required', message: 'Unidade principal obrigatória.' }]);
      }
      if (input.isActive === false) {
        await assertAnotherActiveUnit(tx, organizationId, id, { alreadyLocked: true });
      }
      if (input.slug) {
        const duplicate = await tx.unit.findFirst({
          where: { organizationId, slug: input.slug, id: { not: id } },
          select: { id: true },
        });
        if (duplicate) {
          throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'Slug já utilizado nesta organização.');
        }
      }
      if (input.isDefault === true) {
        await tx.unit.updateMany({ where: { organizationId, isDefault: true }, data: { isDefault: false } });
      }
      const data = {
        ...('name' in input ? { name: input.name } : {}),
        ...('slug' in input ? { slug: input.slug } : {}),
        ...('code' in input ? { code: input.code } : {}),
        ...('email' in input ? { email: input.email } : {}),
        ...('phone' in input ? { phone: input.phone } : {}),
        ...('instagram' in input ? { instagram: input.instagram } : {}),
        ...('openingHours' in input ? { openingHours: input.openingHours } : {}),
        ...('timezone' in input ? { timezone: input.timezone } : {}),
        ...('isDefault' in input ? { isDefault: input.isDefault } : {}),
        ...('isActive' in input ? { isActive: input.isActive } : {}),
        // Unidade desativada deixa de ser principal; a promoção acontece abaixo [§2]
        ...(input.isActive === false ? { isDefault: false } : {}),
        ...(input.address ? {
          ...('addressLine1' in input.address ? { addressLine1: input.address.addressLine1 } : {}),
          ...('addressLine2' in input.address ? { addressLine2: input.address.addressLine2 } : {}),
          ...('neighborhood' in input.address ? { neighborhood: input.address.neighborhood } : {}),
          ...('city' in input.address ? { city: input.address.city } : {}),
          ...('state' in input.address ? { state: input.address.state } : {}),
          ...('postalCode' in input.address ? { postalCode: input.address.postalCode } : {}),
          ...('country' in input.address ? { country: input.address.country } : {}),
        } : {}),
      };
      const row = await tx.unit.update({ where: { organizationId_id: { organizationId, id } }, data });
      const promoted = touchesDefaultOrActive
        ? await ensureActiveDefaultUnit(tx, organizationId)
        : null;
      return { updated: promoted === id ? { ...row, isDefault: true } : row, promotedUnitId: promoted };
    });
    await this.auditService.record({ organizationId, unitId: id, actorUserId: user.userId,
      action: 'unit.updated', resourceType: 'unit', resourceId: id,
      requestId: meta.requestId, ipAddress: meta.ipAddress, userAgent: meta.userAgent,
      metadata: { fields: Object.keys(input) },
    });
    await this.recordPromotion(organizationId, user, promotedUnitId, id, meta);
    return serializeUnit(updated);
  }

  private async recordPromotion(
    organizationId: string,
    user: AuthenticatedUser,
    promotedUnitId: string | null,
    previousUnitId: string,
    meta: UnitMutationMeta,
  ): Promise<void> {
    if (!promotedUnitId) return;
    await this.auditService.record({ organizationId, unitId: promotedUnitId, actorUserId: user.userId,
      action: 'unit.default_promoted', resourceType: 'unit', resourceId: promotedUnitId,
      requestId: meta.requestId, ipAddress: meta.ipAddress, userAgent: meta.userAgent,
      metadata: { previousUnitId, reason: 'previous_default_deactivated_or_deleted' },
    });
  }
}
