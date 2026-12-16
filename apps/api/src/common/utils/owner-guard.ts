import { HttpStatus } from '@nestjs/common';
import type { Prisma, UserStatus } from '@prisma/client';
import type { SystemRoleCode } from '@shapeiro/contracts';
import { ApiException } from '../exceptions/api.exception';

export const OWNER_ROLE_CODE: SystemRoleCode = 'OWNER';

type OwnerGuardTx = Pick<Prisma.TransactionClient, '$queryRaw' | 'role' | 'user'>;

export interface OwnerChange {
  organizationId: string;
  userId: string;
  currentRoleId: string;
  currentStatus: UserStatus;
  /** Papel após a mudança (undefined = não muda). */
  nextRoleId?: string;
  /** Status após a mudança (undefined = não muda). `null` = usuário removido. */
  nextStatus?: UserStatus | null;
}

/**
 * BUSINESS-RULES §15: a organização nunca fica sem nenhum OWNER ativo.
 * Deve rodar dentro da transação que aplica a mudança. Trava a linha da organização
 * para serializar rebaixamentos concorrentes (dois donos rebaixando um ao outro).
 */
export async function assertKeepsActiveOwner(tx: OwnerGuardTx, change: OwnerChange): Promise<void> {
  const roleChanges = change.nextRoleId !== undefined && change.nextRoleId !== change.currentRoleId;
  const statusChanges = change.nextStatus !== undefined && change.nextStatus !== change.currentStatus;
  if (!roleChanges && !statusChanges) return;

  await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${change.organizationId} FOR UPDATE`;

  const currentRole = await tx.role.findFirst({
    where: { organizationId: change.organizationId, id: change.currentRoleId },
    select: { code: true },
  });
  const isActiveOwnerNow = currentRole?.code === OWNER_ROLE_CODE && change.currentStatus === 'ACTIVE';
  if (!isActiveOwnerNow) return;

  let staysOwner = true;
  if (roleChanges) {
    const nextRole = await tx.role.findFirst({
      where: { organizationId: change.organizationId, id: change.nextRoleId, deletedAt: null },
      select: { code: true },
    });
    staysOwner = nextRole?.code === OWNER_ROLE_CODE;
  }
  const staysActive = change.nextStatus === undefined ? true : change.nextStatus === 'ACTIVE';
  if (staysOwner && staysActive) return;

  const otherActiveOwners = await tx.user.count({
    where: {
      organizationId: change.organizationId,
      id: { not: change.userId },
      deletedAt: null,
      status: 'ACTIVE',
      role: { code: OWNER_ROLE_CODE, deletedAt: null },
    },
  });
  if (otherActiveOwners === 0) {
    throw new ApiException(
      HttpStatus.CONFLICT,
      'CONFLICT',
      'A academia precisa de ao menos um dono ativo. Promova outro usuário a dono antes de alterar este.',
      [{ field: 'roleId', code: 'last_active_owner', message: 'Último dono ativo da academia.' }],
    );
  }
}
