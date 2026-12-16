import { CanActivate, createParamDecorator, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedMember, RequestWithContext } from '../../common/types/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { TokenService } from '../auth/token.service';

/**
 * Autentica o aluno do app: token assinado com o segredo derivado do app (o da equipe não vale
 * aqui, e vice-versa), sessão viva e aluno/academia ativos. Confere no banco a cada requisição,
 * para que sair, revogar o acesso ou excluir o aluno valha na hora.
 */
@Injectable()
export class MemberAuthGuard implements CanActivate {
  constructor(private readonly tokens: TokenService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const header = request.headers.authorization;
    const raw = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!raw) throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Entre no app para continuar.');
    let payload;
    try {
      payload = await this.tokens.verifyMemberAccessToken(raw);
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw new ApiException(HttpStatus.UNAUTHORIZED, 'TOKEN_EXPIRED', 'Sessão expirada.');
      }
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'TOKEN_INVALID', 'Sessão inválida.');
    }
    const [account, session] = await Promise.all([
      this.prisma.memberAppAccount.findFirst({
        where: {
          id: payload.sub, memberId: payload.mid, organizationId: payload.orgId,
          member: { deletedAt: null }, organization: { status: 'ACTIVE', deletedAt: null },
        },
        select: { id: true },
      }),
      this.prisma.memberAppSession.findFirst({
        where: { accountId: payload.sub, familyId: payload.sid, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true },
      }),
    ]);
    if (!account || !session) throw new ApiException(HttpStatus.UNAUTHORIZED, 'TOKEN_REVOKED', 'Sessão encerrada. Entre de novo.');
    request.member = { accountId: payload.sub, memberId: payload.mid, organizationId: payload.orgId, sessionFamilyId: payload.sid };
    return true;
  }
}

export const CurrentMember = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthenticatedMember => {
  const member = ctx.switchToHttp().getRequest<RequestWithContext>().member;
  if (!member) throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Entre no app para continuar.');
  return member;
});
