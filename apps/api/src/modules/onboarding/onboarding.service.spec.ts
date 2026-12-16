import { DEFAULT_ROLE_PERMISSIONS, MODULE_CATALOG, PERMISSION_CATALOG, SYSTEM_ROLE_CODES } from '@shapeiro/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { PasswordService } from '../auth/password.service';
import { OnboardingRequestSchema } from './onboarding.schema';
import { OnboardingService } from './onboarding.service';
import { enforceStrictSchema } from '../../common/pipes/zod-validation.pipe';

const input = OnboardingRequestSchema.parse({
  organization: { name: 'Academia X', slug: 'academia-x' },
  unit: { name: 'Matriz', slug: 'matriz' },
  owner: { fullName: 'Dona X', email: ' DONA@X.COM ', password: 'SenhaForte!1' },
});

function setup(existingOrganizations: number) {
  let seq = 0;
  const id = (prefix: string) => `${prefix}_${++seq}`;
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    organization: { count: vi.fn().mockResolvedValue(existingOrganizations),
      create: vi.fn(async ({ data }: { data: { slug: string } }) => ({ id: 'org_1', slug: data.slug })) },
    permission: { upsert: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue(PERMISSION_CATALOG.map((p) => ({ id: `perm_${p.key}`, key: p.key }))) },
    unit: { create: vi.fn().mockResolvedValue({ id: 'unit_1' }) },
    role: { create: vi.fn(async (_args: { data: Record<string, unknown> }) => ({ id: id('role') })) },
    rolePermission: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    organizationModule: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    user: { create: vi.fn().mockResolvedValue({ id: 'user_1' }) },
    userUnitAccess: { create: vi.fn().mockResolvedValue({}) },
  };
  const prisma = { organization: { count: vi.fn().mockResolvedValue(existingOrganizations) },
    $transaction: vi.fn(async (cb: (t: unknown) => Promise<unknown>) => cb(tx)) };
  const passwords = { hash: vi.fn().mockResolvedValue('hashed') };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const service = new OnboardingService(prisma as unknown as PrismaService,
    passwords as unknown as PasswordService, audit as unknown as AuditService);
  return { service, tx, audit, prisma };
}

describe('OnboardingService — BUSINESS-RULES §1', () => {
  it('normaliza e-mail do dono e recusa chaves extras no modo estrito do pipe', () => {
    expect(input.owner.email).toBe('dona@x.com');
    const strict = enforceStrictSchema(OnboardingRequestSchema);
    expect(strict.safeParse({ ...input, organization: { ...input.organization, status: 'ACTIVE' } }).success).toBe(false);
  });

  it('status.required reflete se existe organização', async () => {
    await expect(setup(0).service.status()).resolves.toEqual({ required: true });
    await expect(setup(1).service.status()).resolves.toEqual({ required: false });
  });

  it('recusa com 409 onboarding_closed se já existe organização, sob advisory lock, sem criar nada', async () => {
    const { service, tx, audit } = setup(1);
    await expect(service.onboard(input)).rejects.toMatchObject({
      code: 'CONFLICT', details: [expect.objectContaining({ code: 'onboarding_closed' })] });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.organization.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('cria academia, unidade principal ativa, 7 papéis com a matriz §15, módulos padrão e dono com acesso total', async () => {
    const { service, tx, audit } = setup(0);
    const result = await service.onboard(input);

    expect(tx.unit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ isDefault: true, isActive: true }) });
    expect(tx.role.create).toHaveBeenCalledTimes(SYSTEM_ROLE_CODES.length);
    for (const [index, code] of SYSTEM_ROLE_CODES.entries()) {
      expect(tx.role.create.mock.calls[index]![0]).toMatchObject({ data: { code, isSystem: true } });
    }
    const granted = tx.rolePermission.createMany.mock.calls.flatMap(([arg]) => arg.data as Array<{ roleId: string }>);
    const totalExpected = SYSTEM_ROLE_CODES.reduce((sum, code) => sum + DEFAULT_ROLE_PERMISSIONS[code].length, 0);
    expect(granted).toHaveLength(totalExpected);

    const modules = tx.organizationModule.createMany.mock.calls[0]![0].data as Array<{ moduleKey: string; enabled: boolean }>;
    expect(modules).toHaveLength(MODULE_CATALOG.length);
    expect(modules.find((m) => m.moduleKey === 'core')?.enabled).toBe(true);
    expect(modules.find((m) => m.moduleKey === 'crossfit')?.enabled).toBe(false);

    expect(tx.user.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      roleId: result.roleIds.OWNER, email: 'dona@x.com', passwordHash: 'hashed', allUnitsAccess: true, status: 'ACTIVE' }) });
    expect(tx.userUnitAccess.create).toHaveBeenCalledWith({ data: expect.objectContaining({ unitId: 'unit_1', isDefault: true }) });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'organization.onboarded', organizationId: 'org_1' }));
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('SenhaForte');
  });
});
