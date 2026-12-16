import { describe, expect, it, vi } from 'vitest';
import { assertKeepsActiveOwner } from './owner-guard';

function makeTx(roles: Record<string, string>, otherActiveOwners: number) {
  return {
    $queryRaw: vi.fn().mockResolvedValue([]),
    role: { findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
      roles[where.id] ? { code: roles[where.id] } : null) },
    user: { count: vi.fn().mockResolvedValue(otherActiveOwners) },
  };
}

const roles = { r_owner: 'OWNER', r_admin: 'ADMIN' };
const base = { organizationId: 'org_a', userId: 'u1', currentRoleId: 'r_owner', currentStatus: 'ACTIVE' as const };

describe('assertKeepsActiveOwner — BUSINESS-RULES §15', () => {
  it('bloqueia rebaixar o último dono ativo (409 last_active_owner) com trava da organização', async () => {
    const tx = makeTx(roles, 0);
    await expect(assertKeepsActiveOwner(tx as never, { ...base, nextRoleId: 'r_admin' }))
      .rejects.toMatchObject({ code: 'CONFLICT', details: [expect.objectContaining({ code: 'last_active_owner' })] });
    const [sql, orgId] = tx.$queryRaw.mock.calls[0]!;
    expect((sql as string[]).join('?')).toMatch(/FROM organizations WHERE id = \? FOR UPDATE/);
    expect(orgId).toBe('org_a');
  });

  it.each(['SUSPENDED', 'INACTIVE', 'INVITED'] as const)('bloqueia mudar o status do último dono para %s', async (status) => {
    await expect(assertKeepsActiveOwner(makeTx(roles, 0) as never, { ...base, nextStatus: status }))
      .rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('bloqueia remoção (nextStatus null) do último dono', async () => {
    await expect(assertKeepsActiveOwner(makeTx(roles, 0) as never, { ...base, nextStatus: null }))
      .rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('permite rebaixar quando existe outro dono ativo', async () => {
    await expect(assertKeepsActiveOwner(makeTx(roles, 1) as never, { ...base, nextRoleId: 'r_admin' })).resolves.toBeUndefined();
  });

  it('não consulta nada quando papel e status não mudam', async () => {
    const tx = makeTx(roles, 0);
    await assertKeepsActiveOwner(tx as never, { ...base, nextRoleId: 'r_owner', nextStatus: 'ACTIVE' });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('ignora usuários que não são donos ativos', async () => {
    await expect(assertKeepsActiveOwner(makeTx(roles, 0) as never,
      { ...base, currentRoleId: 'r_admin', nextStatus: 'SUSPENDED' })).resolves.toBeUndefined();
    await expect(assertKeepsActiveOwner(makeTx(roles, 0) as never,
      { ...base, currentStatus: 'SUSPENDED', nextRoleId: 'r_admin' })).resolves.toBeUndefined();
  });
});
