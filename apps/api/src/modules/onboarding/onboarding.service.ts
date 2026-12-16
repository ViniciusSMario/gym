import { HttpStatus, Injectable } from '@nestjs/common';
import type { ModuleKey as PrismaModuleKey } from '@prisma/client';
import {
  DEFAULT_ROLE_PERMISSIONS,
  MODULE_CATALOG,
  PERMISSION_CATALOG,
  SYSTEM_ROLE_CODES,
  SYSTEM_ROLE_LABELS,
  type SystemRoleCode,
} from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from '../auth/password.service';
import type { OnboardingRequest, OnboardingStatus } from './onboarding.schema';

/** Chave fixa do advisory lock que serializa tentativas simultâneas de primeiro acesso. */
export const ONBOARDING_LOCK_KEY = 7_212_026_001;

/** Mantido por compatibilidade: os nomes dos perfis vivem em @shapeiro/contracts. */
export const DEFAULT_ROLE_LABELS = SYSTEM_ROLE_LABELS;

export interface OnboardingResult {
  organizationId: string;
  organizationSlug: string;
  unitId: string;
  ownerUserId: string;
  roleIds: Record<SystemRoleCode, string>;
}

export interface OnboardingMeta {
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class OnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
  ) {}

  async status(): Promise<OnboardingStatus> {
    // Qualquer organização (inclusive removida logicamente) fecha o primeiro acesso.
    const count = await this.prisma.organization.count();
    return { required: count === 0 };
  }

  /**
   * BUSINESS-RULES §1: cria academia + unidade principal + dono + papéis padrão (§15)
   * + módulos padrão numa única transação. Só funciona se não existir nenhuma organização.
   */
  async onboard(input: OnboardingRequest, meta: OnboardingMeta = {}): Promise<OnboardingResult> {
    const passwordHash = await this.passwords.hash(input.owner.password);
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      // Serializa tentativas simultâneas: a segunda espera e enxerga a organização criada.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ONBOARDING_LOCK_KEY}::bigint)`;
      if ((await tx.organization.count()) > 0) {
        throw new ApiException(HttpStatus.CONFLICT, 'CONFLICT',
          'O primeiro acesso já foi concluído. Entre com a conta do dono da academia.',
          [{ field: 'body', code: 'onboarding_closed', message: 'Primeiro acesso indisponível.' }]);
      }

      // Catálogo RBAC garantido mesmo sem `prisma:seed` (instalação nova).
      for (const permission of PERMISSION_CATALOG) {
        await tx.permission.upsert({
          where: { key: permission.key },
          update: {},
          create: {
            key: permission.key,
            resource: permission.resource,
            action: permission.action,
            description: permission.description,
          },
        });
      }
      const permissionRows = await tx.permission.findMany({ select: { id: true, key: true } });
      const permissionIdByKey = new Map(permissionRows.map((row) => [row.key, row.id]));

      const timezone = input.organization.timezone ?? 'America/Sao_Paulo';
      const organization = await tx.organization.create({
        data: {
          name: input.organization.name,
          slug: input.organization.slug,
          legalName: input.organization.legalName ?? null,
          document: input.organization.document ?? null,
          timezone,
          status: 'ACTIVE',
        },
      });
      const organizationId = organization.id;

      // Academia única (ADR-007): a unidade é a própria academia quando não vier informada
      const unit = await tx.unit.create({
        data: {
          organizationId,
          name: input.unit?.name ?? input.organization.name,
          slug: input.unit?.slug ?? 'principal',
          timezone: input.unit?.timezone ?? timezone,
          isDefault: true,
          isActive: true,
        },
      });

      const roleIds = {} as Record<SystemRoleCode, string>;
      for (const code of SYSTEM_ROLE_CODES) {
        const role = await tx.role.create({
          data: {
            organizationId,
            code,
            name: DEFAULT_ROLE_LABELS[code].name,
            description: DEFAULT_ROLE_LABELS[code].description,
            // Perfis fixos da academia única (ADR-007)
            isSystem: true,
          },
        });
        roleIds[code] = role.id;
        const keys = DEFAULT_ROLE_PERMISSIONS[code];
        const permissionIds = keys.map((key) => {
          const permissionId = permissionIdByKey.get(key);
          if (!permissionId) {
            throw new ApiException(HttpStatus.INTERNAL_SERVER_ERROR, 'INTERNAL_ERROR',
              `Permissão ${key} ausente no catálogo.`);
          }
          return permissionId;
        });
        if (permissionIds.length > 0) {
          await tx.rolePermission.createMany({
            data: permissionIds.map((permissionId) => ({ organizationId, roleId: role.id, permissionId })),
          });
        }
      }

      await tx.organizationModule.createMany({
        data: MODULE_CATALOG.map((module) => {
          const enabled = module.required || module.defaultEnabled;
          return {
            organizationId,
            moduleKey: module.key as PrismaModuleKey,
            enabled,
            enabledAt: enabled ? now : null,
          };
        }),
      });

      const owner = await tx.user.create({
        data: {
          organizationId,
          roleId: roleIds.OWNER,
          email: input.owner.email,
          passwordHash,
          fullName: input.owner.fullName,
          status: 'ACTIVE',
          allUnitsAccess: true,
        },
      });
      await tx.userUnitAccess.create({
        data: { organizationId, userId: owner.id, unitId: unit.id, isDefault: true },
      });

      return {
        organizationId,
        organizationSlug: organization.slug,
        unitId: unit.id,
        ownerUserId: owner.id,
        roleIds,
      };
    });

    await this.audit.record({
      organizationId: result.organizationId,
      unitId: result.unitId,
      actorUserId: result.ownerUserId,
      action: 'organization.onboarded',
      resourceType: 'organization',
      resourceId: result.organizationId,
      requestId: meta.requestId ?? null,
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent ?? null,
      metadata: { unitId: result.unitId, roles: [...SYSTEM_ROLE_CODES] },
    });

    return result;
  }
}
