import { Injectable } from '@nestjs/common';
import { RoleSchema, type Role } from '@shapeiro/contracts';
import { PrismaService } from '../../prisma/prisma.service';

const includePermissions = { rolePermissions: { include: { permission: true } } } as const;

function serializeRole(row: {
  id: string; organizationId: string; code: string; name: string; description: string | null;
  isSystem: boolean; createdAt: Date; updatedAt: Date;
  rolePermissions: Array<{ permission: { key: string } }>;
}): Role {
  return RoleSchema.parse({ ...row,
    permissions: row.rolePermissions.map((value) => value.permission.key),
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  });
}

@Injectable()
export class RolesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(organizationId: string): Promise<Role[]> {
    const rows = await this.prisma.role.findMany({ where: { organizationId, deletedAt: null },
      include: includePermissions, orderBy: { name: 'asc' } });
    return rows.map(serializeRole);
  }
}
