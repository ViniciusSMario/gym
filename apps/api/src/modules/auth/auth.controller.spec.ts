import { describe, expect, it, vi } from 'vitest';
import type { RequestWithContext } from '../../common/types/request-context';
import { REFRESH_TOKEN_COOKIE_NAME } from './auth.constants';
import { AuthController } from './auth.controller';
import type { AuthService } from './auth.service';
import type { TokenService } from './token.service';

// Testes unitários do POST /auth/refresh (AuthService mockado). Integração real: suíte e2e (test/).

function setup(cookies: Record<string, unknown> = {}) {
  const authService = {
    refresh: vi.fn().mockResolvedValue({
      tokens: { tokenType: 'Bearer', accessToken: 'jwt_new', accessTokenExpiresAt: '2026-12-12T10:00:00.000Z',
        refreshToken: 'raw_new', refreshTokenExpiresAt: '2026-12-19T10:00:00.000Z' },
      user: { id: 'usr_a' },
    }),
  };
  const tokenService = { getRefreshTtlMs: () => 7 * 24 * 60 * 60 * 1000 };
  const controller = new AuthController(authService as unknown as AuthService, tokenService as unknown as TokenService);
  const res = { cookie: vi.fn(), clearCookie: vi.fn() };
  const req = { cookies, headers: { 'user-agent': 'vitest' }, ip: '127.0.0.1', requestId: 'req_1' } as unknown as RequestWithContext;
  return { authService, controller, res, req };
}

describe('AuthController.refresh — cookie HttpOnly x body', () => {
  it('sem cookie e sem body responde 401 TOKEN_INVALID sem chamar o serviço', async () => {
    const { controller, res, req, authService } = setup();
    await expect(controller.refresh(undefined, req, res as never)).rejects.toMatchObject({
      code: 'TOKEN_INVALID', message: 'Refresh token ausente ou inválido.',
    });
    await expect(controller.refresh({}, req, res as never)).rejects.toMatchObject({ code: 'TOKEN_INVALID' });
    expect(authService.refresh).not.toHaveBeenCalled();
  });

  it('body com chave extra responde 400 VALIDATION_ERROR (com ou sem cookie)', async () => {
    const semCookie = setup();
    await expect(semCookie.controller.refresh({ refreshToken: 'raw_old', organizationId: 'org_b' }, semCookie.req, semCookie.res as never))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    const comCookie = setup({ [REFRESH_TOKEN_COOKIE_NAME]: 'raw_old' });
    await expect(comCookie.controller.refresh({ unitId: 'unit_x' }, comCookie.req, comCookie.res as never))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(semCookie.authService.refresh).not.toHaveBeenCalled();
    expect(comCookie.authService.refresh).not.toHaveBeenCalled();
  });

  it('refreshToken vazio, de tipo inválido ou longo demais no body responde 400', async () => {
    const { controller, res, req, authService } = setup();
    for (const refreshToken of ['', 123, 'x'.repeat(513)]) {
      await expect(controller.refresh({ refreshToken }, req, res as never)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(authService.refresh).not.toHaveBeenCalled();
  });

  it('token no body sem cookie segue o fluxo normal e devolve o refreshToken no JSON', async () => {
    const { controller, res, req, authService } = setup();
    const result = await controller.refresh({ refreshToken: 'raw_old' }, req, res as never);
    expect(authService.refresh).toHaveBeenCalledWith('raw_old', expect.objectContaining({ requestId: 'req_1', ipAddress: '127.0.0.1' }));
    expect(result.tokens.refreshToken).toBe('raw_new');
    expect(res.cookie).toHaveBeenCalledWith(REFRESH_TOKEN_COOKIE_NAME, 'raw_new', expect.objectContaining({ httpOnly: true }));
  });

  it('cookie presente segue o fluxo normal, prevalece sobre o body e omite refreshToken do JSON', async () => {
    const { controller, res, req, authService } = setup({ [REFRESH_TOKEN_COOKIE_NAME]: 'raw_cookie' });
    const result = await controller.refresh({ refreshToken: 'raw_body' }, req, res as never);
    expect(authService.refresh).toHaveBeenCalledWith('raw_cookie', expect.anything());
    expect(result.tokens).not.toHaveProperty('refreshToken');
    expect(res.cookie).toHaveBeenCalledWith(REFRESH_TOKEN_COOKIE_NAME, 'raw_new', expect.objectContaining({ httpOnly: true }));
  });

  it('cookie vazio é tratado como ausente (usa o body ou responde 401)', async () => {
    const { controller, res, req, authService } = setup({ [REFRESH_TOKEN_COOKIE_NAME]: '' });
    await expect(controller.refresh({}, req, res as never)).rejects.toMatchObject({ code: 'TOKEN_INVALID' });
    await controller.refresh({ refreshToken: 'raw_body' }, req, res as never);
    expect(authService.refresh).toHaveBeenCalledWith('raw_body', expect.anything());
  });

  it('cookie não-string (JSON do cookie-parser) ou longo demais responde 401 e limpa o cookie, sem cair no body', async () => {
    for (const value of [{ injected: true }, 'x'.repeat(513)]) {
      const { controller, res, req, authService } = setup({ [REFRESH_TOKEN_COOKIE_NAME]: value });
      await expect(controller.refresh({ refreshToken: 'raw_body' }, req, res as never)).rejects.toMatchObject({ code: 'TOKEN_INVALID' });
      expect(res.clearCookie).toHaveBeenCalledWith(REFRESH_TOKEN_COOKIE_NAME, expect.anything());
      expect(authService.refresh).not.toHaveBeenCalled();
    }
  });

  it('falha do serviço limpa o cookie e propaga o erro', async () => {
    const { controller, res, req, authService } = setup({ [REFRESH_TOKEN_COOKIE_NAME]: 'raw_revoked' });
    authService.refresh.mockRejectedValueOnce(Object.assign(new Error('revoked'), { code: 'TOKEN_REVOKED' }));
    await expect(controller.refresh({}, req, res as never)).rejects.toMatchObject({ code: 'TOKEN_REVOKED' });
    expect(res.clearCookie).toHaveBeenCalledWith(REFRESH_TOKEN_COOKIE_NAME, expect.anything());
  });
});
