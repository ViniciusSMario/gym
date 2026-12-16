import type { PrismaClient } from '@prisma/client';
import { DEFAULT_ROLE_PERMISSIONS, SYSTEM_ROLE_CODES, SYSTEM_ROLE_LABELS } from '@shapeiro/contracts';

export interface SystemRolesSyncResult {
  organizations: number;
  created: number;
  updated: number;
}

/**
 * Academia única (ADR-007): garante os 4 perfis fixos (Dono, Gestor, Professor, Recepção) em cada
 * academia, com nome, descrição e permissões iguais ao código. Idempotente; perfis antigos
 * fora desses 4 e os usuários ligados a eles não são alterados nem apagados.
 */
export async function syncSystemRoles(prisma: PrismaClient, organizationIds?: string[]): Promise<SystemRolesSyncResult> {
  const organizations = await prisma.organization.findMany({
    where: { deletedAt: null, ...(organizationIds ? { id: { in: organizationIds } } : {}) },
    select: { id: true },
  });
  const permissions = await prisma.permission.findMany({ select: { id: true, key: true } });
  const permissionIdByKey = new Map(permissions.map((row) => [row.key, row.id]));
  const result: SystemRolesSyncResult = { organizations: organizations.length, created: 0, updated: 0 };

  for (const { id: organizationId } of organizations) {
    for (const code of SYSTEM_ROLE_CODES) {
      const label = SYSTEM_ROLE_LABELS[code];
      const permissionIds = DEFAULT_ROLE_PERMISSIONS[code].map((key) => {
        const permissionId = permissionIdByKey.get(key);
        if (!permissionId) throw new Error(`Permissão ${key} ausente no catálogo; rode o seed das permissões antes.`);
        return permissionId;
      });
      await prisma.$transaction(async (tx) => {
        const existing = await tx.role.findUnique({ where: { organizationId_code: { organizationId, code } } });
        const role = existing
          ? await tx.role.update({
            where: { id: existing.id },
            data: { name: label.name, description: label.description, isSystem: true, deletedAt: null },
          })
          : await tx.role.create({
            data: { organizationId, code, name: label.name, description: label.description, isSystem: true },
          });
        if (existing) result.updated += 1; else result.created += 1;
        await tx.rolePermission.deleteMany({ where: { organizationId, roleId: role.id } });
        if (permissionIds.length > 0) {
          await tx.rolePermission.createMany({
            data: permissionIds.map((permissionId) => ({ organizationId, roleId: role.id, permissionId })),
          });
        }
      });
    }
  }
  return result;
}
