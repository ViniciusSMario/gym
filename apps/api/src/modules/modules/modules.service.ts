import { HttpStatus, Injectable } from '@nestjs/common';
import { ModuleKey as DbModuleKey, Prisma } from '@prisma/client';
import { MODULE_CATALOG, OrganizationModulesResponse, OrganizationModulesResponseSchema, UpdateOrganizationModulesInput } from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class ModulesService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(organizationId: string): Promise<OrganizationModulesResponse> {
    const rows = await this.prisma.organizationModule.findMany({
      where: { organizationId }, orderBy: { moduleKey: 'asc' },
    });
    return OrganizationModulesResponseSchema.parse({ organizationId, modules: rows.map((row) => ({
      ...row, config: row.config ?? null,
      enabledAt: row.enabledAt?.toISOString() ?? null,
      disabledAt: row.disabledAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    })) });
  }

  async update(organizationId: string, actorUserId: string,
    input: UpdateOrganizationModulesInput): Promise<OrganizationModulesResponse> {
    const keys = input.modules.map((item) => item.moduleKey);
    if (new Set(keys).size !== keys.length) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Módulos duplicados na requisição.');
    }
    const required = input.modules.find((item) => !item.enabled && MODULE_CATALOG.some((m) => m.key === item.moduleKey && m.required));
    if (required) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', `O módulo ${required.moduleKey} não pode ser desativado.`);
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      for (const item of input.modules) {
        const config = item.config === undefined ? undefined : item.config === null
          ? Prisma.JsonNull : item.config as Prisma.InputJsonValue;
        await tx.organizationModule.upsert({
          where: { organizationId_moduleKey: { organizationId, moduleKey: item.moduleKey as DbModuleKey } },
          create: { organizationId, moduleKey: item.moduleKey as DbModuleKey, enabled: item.enabled,
            enabledAt: item.enabled ? now : null, disabledAt: item.enabled ? null : now,
            ...(config !== undefined ? { config } : {}) },
          update: { enabled: item.enabled, enabledAt: item.enabled ? now : null,
            disabledAt: item.enabled ? null : now, ...(config !== undefined ? { config } : {}) },
        });
      }
    });
    await this.audit.record({ organizationId, actorUserId, action: 'organization.module_toggled',
      resourceType: 'organization', resourceId: organizationId,
      metadata: { modules: input.modules.map(({ moduleKey, enabled }) => ({ moduleKey, enabled })) },
    });
    return this.list(organizationId);
  }
}
