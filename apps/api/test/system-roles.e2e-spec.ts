import { DEFAULT_ROLE_PERMISSIONS, SYSTEM_ROLE_CODES, SYSTEM_ROLE_LABELS } from '@shapeiro/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { syncSystemRoles } from '../src/modules/roles/system-roles';
import { createPhase0TestContext, type Phase0TestContext, teardownPhase0TestContext } from './helpers/phase0-test-harness';

/** Academia única (ADR-007): `prisma:seed` garante os 4 perfis fixos em instalações que já existiam. */
describe('Perfis fixos da academia (ROLE-SYNC)', () => {
  let ctx: Phase0TestContext;

  beforeAll(async () => {
    ctx = await createPhase0TestContext();
  });

  afterAll(async () => {
    if (ctx) await teardownPhase0TestContext(ctx);
  });

  it('ROLE-SYNC-01: cria Dono, Gestor, Professor e Recepção com as permissões padrão, sem mexer no perfil antigo', async () => {
    const orgId = ctx.fixtures.orgB.id;
    const first = await syncSystemRoles(ctx.prisma, [orgId]);
    expect(first).toEqual({ organizations: 1, created: SYSTEM_ROLE_CODES.length, updated: 0 });

    const roles = await ctx.prisma.role.findMany({
      where: { organizationId: orgId },
      include: { rolePermissions: { include: { permission: { select: { key: true } } } } },
    });
    for (const code of SYSTEM_ROLE_CODES) {
      const role = roles.find((r) => r.code === code)!;
      expect(role).toMatchObject({ name: SYSTEM_ROLE_LABELS[code].name, isSystem: true });
      expect(role.rolePermissions.map((rp) => rp.permission.key).sort()).toEqual([...DEFAULT_ROLE_PERMISSIONS[code]].sort());
    }
    // Perfil antigo e o usuário dele continuam como estavam
    expect(roles.find((r) => r.id === ctx.fixtures.orgB.roleAdminId)).toBeDefined();
    const adminB = await ctx.prisma.user.findUniqueOrThrow({ where: { id: ctx.fixtures.orgB.adminB.id } });
    expect(adminB.roleId).toBe(ctx.fixtures.orgB.roleAdminId);
    // Outra academia não é tocada quando o filtro é usado
    expect(await ctx.prisma.role.count({ where: { organizationId: ctx.fixtures.orgA.id, code: 'INSTRUCTOR' } })).toBe(0);
  });

  it('ROLE-SYNC-02: rodar de novo é idempotente e devolve permissões alteradas ao padrão', async () => {
    const orgId = ctx.fixtures.orgB.id;
    const instructor = await ctx.prisma.role.findUniqueOrThrow({ where: { organizationId_code: { organizationId: orgId, code: 'INSTRUCTOR' } } });
    await ctx.prisma.rolePermission.deleteMany({ where: { roleId: instructor.id } });

    const second = await syncSystemRoles(ctx.prisma, [orgId]);
    expect(second).toEqual({ organizations: 1, created: 0, updated: SYSTEM_ROLE_CODES.length });
    expect(await ctx.prisma.role.count({ where: { organizationId: orgId, code: { in: [...SYSTEM_ROLE_CODES] } } }))
      .toBe(SYSTEM_ROLE_CODES.length);
    expect(await ctx.prisma.rolePermission.count({ where: { roleId: instructor.id } })).toBe(DEFAULT_ROLE_PERMISSIONS.INSTRUCTOR.length);
  });
});
