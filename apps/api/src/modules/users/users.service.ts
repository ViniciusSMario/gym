import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { assertKeepsActiveOwner } from '../../common/utils/owner-guard';
import { assertCanGrantPermissions, assertCanGrantUnits } from '../../common/utils/privilege';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from '../auth/password.service';
import type { CreateUserBody, UpdateUserBody } from '@shapeiro/contracts';

const userInclude = { unitAccesses: { select: { unitId: true, isDefault: true } } } as const;

function serializeUser(row: {
  id: string; organizationId: string; email: string; fullName: string;
  displayName: string | null; phone: string | null; avatarUrl: string | null;
  locale: string; roleId: string; status: string; allUnitsAccess: boolean;
  specialties: string[]; crefNumber: string | null;
  createdAt: Date; updatedAt: Date; unitAccesses: Array<{ unitId: string; isDefault: boolean }>;
}) {
  return { id: row.id, organizationId: row.organizationId, email: row.email,
    fullName: row.fullName, displayName: row.displayName, phone: row.phone,
    avatarUrl: row.avatarUrl, locale: row.locale, roleId: row.roleId,
    status: row.status, allUnitsAccess: row.allUnitsAccess,
    unitIds: row.unitAccesses.map((access) => access.unitId),
    specialties: row.specialties, crefNumber: row.crefNumber,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService, private readonly passwords: PasswordService,
    private readonly audit: AuditService) {}

  async list(organizationId: string) {
    const rows = await this.prisma.user.findMany({ where: { organizationId, deletedAt: null },
      include: userInclude, orderBy: { fullName: 'asc' } });
    return rows.map(serializeUser);
  }

  private async rolePermissionKeys(organizationId: string, roleId: string): Promise<string[] | null> {
    const role = await this.prisma.role.findFirst({ where: { organizationId, id: roleId, deletedAt: null },
      include: { rolePermissions: { include: { permission: { select: { key: true } } } } } });
    return role ? role.rolePermissions.map((item) => item.permission.key) : null;
  }

  private async validateReferences(organizationId: string, actor: AuthenticatedUser, roleId?: string, unitIds?: string[]) {
    if (roleId) {
      const keys = await this.rolePermissionKeys(organizationId, roleId);
      if (!keys) throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Papel inválido para esta organização.');
      // Anti-escalada: não atribui papel com permissões que o ator não possui
      assertCanGrantPermissions(actor, keys);
    }
    if (unitIds) {
      if (new Set(unitIds).size !== unitIds.length) {
        throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Unidades duplicadas.');
      }
      const count = await this.prisma.unit.count({ where: { organizationId, id: { in: unitIds }, deletedAt: null, isActive: true } });
      if (count !== unitIds.length) {
        throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Unidade inválida para esta organização.');
      }
    }
  }

  async create(organizationId: string, actor: AuthenticatedUser, input: CreateUserBody) {
    const actorUserId = actor.userId;
    assertCanGrantUnits(actor, input.allUnitsAccess, input.unitIds);
    const email = input.email.trim().toLowerCase();
    const duplicate = await this.prisma.user.findFirst({ where: { organizationId, email }, select: { id: true } });
    if (duplicate) throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'E-mail já cadastrado nesta organização.');
    await this.validateReferences(organizationId, actor, input.roleId, input.unitIds);
    const passwordHash = await this.passwords.hash(input.password);
    const row = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { organizationId, email, passwordHash,
        fullName: input.fullName, displayName: input.displayName ?? null,
        phone: input.phone ?? null, avatarUrl: input.avatarUrl ?? null,
        locale: input.locale ?? 'pt-BR', roleId: input.roleId,
        status: input.status ?? 'ACTIVE', allUnitsAccess: input.allUnitsAccess,
        specialties: input.specialties ?? [], crefNumber: input.crefNumber ?? null } });
      if (input.unitIds.length) await tx.userUnitAccess.createMany({ data: input.unitIds.map((unitId, index) => ({
        organizationId, userId: user.id, unitId, isDefault: index === 0,
      })) });
      return tx.user.findUniqueOrThrow({ where: { organizationId_id: { organizationId, id: user.id } }, include: userInclude });
    });
    await this.audit.record({ organizationId, actorUserId, action: 'user.created',
      resourceType: 'user', resourceId: row.id, metadata: { roleId: input.roleId } });
    return serializeUser(row);
  }

  async update(organizationId: string, actor: AuthenticatedUser, id: string, input: UpdateUserBody) {
    const actorUserId = actor.userId;
    const existing = await this.prisma.user.findFirst({ where: { organizationId, id, deletedAt: null },
      include: userInclude });
    if (!existing) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Usuário não encontrado.');
    const selfPrivilegeFields = ['roleId', 'status', 'allUnitsAccess', 'unitIds'] as const;
    if (id === actor.userId && selfPrivilegeFields.some((field) => field in input)) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'PERMISSION_DENIED',
        'Não é permitido alterar o próprio papel, status ou acesso a unidades.');
    }
    // Não pode gerenciar usuário mais privilegiado ou fora do seu escopo de unidades
    const targetKeys = (await this.rolePermissionKeys(organizationId, existing.roleId)) ?? [];
    assertCanGrantPermissions(actor, targetKeys);
    assertCanGrantUnits(actor, existing.allUnitsAccess, existing.unitAccesses.map((access) => access.unitId));
    assertCanGrantUnits(actor, input.allUnitsAccess, input.unitIds);
    await this.validateReferences(organizationId, actor, input.roleId, input.unitIds);
    const email = input.email?.trim().toLowerCase();
    if (email && email !== existing.email) {
      const duplicate = await this.prisma.user.findFirst({ where: { organizationId, email, id: { not: id } }, select: { id: true } });
      if (duplicate) throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT', 'E-mail já cadastrado nesta organização.');
    }
    const passwordHash = input.password ? await this.passwords.hash(input.password) : undefined;
    const row = await this.prisma.$transaction(async (tx) => {
      // §15: nunca deixar a academia sem OWNER ativo (trava a organização)
      await assertKeepsActiveOwner(tx, {
        organizationId, userId: id,
        currentRoleId: existing.roleId, currentStatus: existing.status,
        nextRoleId: input.roleId, nextStatus: input.status,
      });
      await tx.user.update({ where: { organizationId_id: { organizationId, id } }, data: {
        ...(email ? { email } : {}),
        ...('fullName' in input ? { fullName: input.fullName } : {}),
        ...('displayName' in input ? { displayName: input.displayName } : {}),
        ...('phone' in input ? { phone: input.phone } : {}),
        ...('avatarUrl' in input ? { avatarUrl: input.avatarUrl } : {}),
        ...('locale' in input ? { locale: input.locale } : {}),
        ...('roleId' in input ? { roleId: input.roleId } : {}),
        ...('status' in input ? { status: input.status } : {}),
        ...('allUnitsAccess' in input ? { allUnitsAccess: input.allUnitsAccess } : {}),
        ...(input.specialties ? { specialties: input.specialties } : {}),
        ...('crefNumber' in input ? { crefNumber: input.crefNumber ?? null } : {}),
        ...(passwordHash ? { passwordHash, passwordChangedAt: new Date() } : {}),
      } });
      if (input.unitIds) {
        await tx.userUnitAccess.deleteMany({ where: { organizationId, userId: id } });
        if (input.unitIds.length) await tx.userUnitAccess.createMany({ data: input.unitIds.map((unitId, index) => ({
          organizationId, userId: id, unitId, isDefault: index === 0,
        })) });
      }
      if (passwordHash || (input.status && input.status !== 'ACTIVE')) {
        await tx.refreshToken.updateMany({ where: { organizationId, userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      return tx.user.findUniqueOrThrow({ where: { organizationId_id: { organizationId, id } }, include: userInclude });
    });
    await this.audit.record({ organizationId, actorUserId, action: 'user.updated',
      resourceType: 'user', resourceId: id, metadata: { fields: Object.keys(input) } });
    return serializeUser(row);
  }
}
