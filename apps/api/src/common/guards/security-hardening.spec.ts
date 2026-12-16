import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { parseAndValidateCorsOrigins, resolveTrustProxyConfig } from '../../main';
import { REFRESH_TOKEN_COOKIE_NAME } from '../../modules/auth/auth.constants';
import type { TokenService } from '../../modules/auth/token.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RequestWithContext } from '../types/request-context';
import { CsrfOriginGuard } from './csrf-origin.guard';
import { JwtAuthGuard } from './jwt-auth.guard';
import { isLoginRequestPath, normalizeRequestPath } from './shapeiro-throttler.guard';

function context(request: Partial<RequestWithContext>): ExecutionContext {
  return { getHandler: () => (() => undefined), getClass: () => class Test {},
    switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

describe('correções de segurança Fase 0', () => {
  it('normaliza query e barra final da rota de login para o limite por IP', () => {
    expect(normalizeRequestPath({ path: '/api/v1/auth/login/?next=/home' } as RequestWithContext)).toBe('/api/v1/auth/login');
    expect(isLoginRequestPath({ originalUrl: '/api/v1/auth/login/?x=1' } as RequestWithContext)).toBe(true);
  });

  it('bloqueia cross-site e mutação com cookie sem origem ou token anti-CSRF', () => {
    const guard = new CsrfOriginGuard();
    const request = { method: 'POST', headers: { 'sec-fetch-site': 'cross-site', cookie: `${REFRESH_TOKEN_COOKIE_NAME}=abc` } };
    expect(() => guard.canActivate(context(request as Partial<RequestWithContext>))).toThrow();
    request.headers['sec-fetch-site'] = 'same-site';
    expect(() => guard.canActivate(context(request as Partial<RequestWithContext>))).toThrow();
    expect(guard.canActivate(context({ ...request,
      headers: { ...request.headers, origin: 'http://localhost:3000' },
    } as Partial<RequestWithContext>))).toBe(true);
  });

  it('rejeita CORS wildcard e interpreta TRUST_PROXY', () => {
    expect(() => parseAndValidateCorsOrigins('*')).toThrow();
    expect(resolveTrustProxyConfig('true')).toBe(1);
    expect(resolveTrustProxyConfig('2')).toBe(2);
  });

  it('rejeita JWT de usuário com papel removido', async () => {
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) };
    const tokens = { verifyAccessToken: vi.fn().mockResolvedValue({ sub: 'user_a', orgId: 'org_a', sid: 'fam_a' }) };
    const prisma = { user: { findFirst: vi.fn().mockResolvedValue({
      id: 'user_a', organizationId: 'org_a', status: 'ACTIVE',
      role: { id: 'role_a', deletedAt: new Date(), rolePermissions: [] },
      organization: { id: 'org_a', status: 'ACTIVE', deletedAt: null },
    }) }, refreshToken: { count: vi.fn() } };
    const guard = new JwtAuthGuard(reflector as unknown as Reflector,
      tokens as unknown as TokenService, prisma as unknown as PrismaService);
    await expect(guard.canActivate(context({ headers: { authorization: 'Bearer token' } } as RequestWithContext)))
      .rejects.toMatchObject({ code: 'TOKEN_REVOKED' });
    expect(prisma.refreshToken.count).not.toHaveBeenCalled();
  });
});
