import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { MEMBER_REFRESH_COOKIE_NAME, REFRESH_TOKEN_COOKIE_NAME } from '../../modules/auth/auth.constants';
import { TokenService } from '../../modules/auth/token.service';
import type { RequestWithContext } from '../types/request-context';

/**
 * Normaliza o caminho da requisição removendo query string e trailing slashes
 * para impedir bypass de regras de rate limit (ex.: /auth/login/ ou /auth/login?x=1).
 */
export function normalizeRequestPath(req: Partial<RequestWithContext>): string {
  const raw = req.path || req.originalUrl || req.url || '';
  const withoutQuery = raw.split('?')[0] ?? '';
  const collapsed = withoutQuery.replace(/\/+$/, '');
  return collapsed.toLowerCase();
}

export function isLoginRequestPath(req: Partial<RequestWithContext>): boolean {
  const normalized = normalizeRequestPath(req);
  return normalized.endsWith('/auth/login');
}

export function isRefreshRequestPath(req: Partial<RequestWithContext>): boolean {
  return normalizeRequestPath(req).endsWith('/auth/refresh');
}

/**
 * Renovação de sessão é contada por sessão (hash do refresh token), não por IP:
 * a recepção de uma academia costuma sair toda pelo mesmo IP, e cada recarga de
 * página renova a sessão. O teto por IP fica no throttler `refreshIp` (app.module).
 */
export function refreshSessionTracker(req: Partial<RequestWithContext>): string | null {
  const fromCookie = req.cookies?.[REFRESH_TOKEN_COOKIE_NAME] || req.cookies?.[MEMBER_REFRESH_COOKIE_NAME];
  const body = req.body as Record<string, unknown> | undefined;
  const fromBody = body && typeof body === 'object' ? body.refreshToken : undefined;
  const token = typeof fromCookie === 'string' && fromCookie ? fromCookie
    : typeof fromBody === 'string' && fromBody ? fromBody : null;
  if (!token || token.length > 512) return null;
  return `refresh:${createHash('sha256').update(token).digest('hex').slice(0, 32)}`;
}

@Injectable()
export class ShapeiroThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    @Optional() private readonly tokenService?: TokenService,
  ) {
    super(options, storageService, reflector);
  }

  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const request = req as unknown as RequestWithContext;
    const ip = request.ip || 'unknown';

    if (isLoginRequestPath(request) && request.body && typeof request.body === 'object') {
      const email = (request.body as Record<string, unknown>).email;
      if (typeof email === 'string' && email.trim().length > 0) {
        return `${ip}:${email.trim().toLowerCase()}`;
      }
    }

    if (isRefreshRequestPath(request)) {
      return refreshSessionTracker(request) ?? ip;
    }

    if (request.user?.organizationId && request.user?.userId) {
      return `${request.user.organizationId}:${request.user.userId}`;
    }

    // Como o ThrottlerGuard executa antes do JwtAuthGuard, verifica o Bearer JWT em memória
    // para aplicar o tracker autenticado `orgId:userId` (sem consultar banco).
    const authHeader = request.headers?.authorization;
    if (
      this.tokenService &&
      typeof authHeader === 'string' &&
      authHeader.startsWith('Bearer ')
    ) {
      const token = authHeader.slice(7).trim();
      if (token) {
        try {
          const payload = await this.tokenService.verifyAccessToken(token);
          return `${payload.orgId}:${payload.sub}`;
        } catch {
          // Token do app do aluno: os alunos saem todos pelo Wi-Fi da academia, então conta por aluno
          try {
            return `member:${(await this.tokenService.verifyMemberAccessToken(token)).sub}`;
          } catch {
            // Token inválido/expirado cai para limitação por IP
          }
        }
      }
    }

    return ip;
  }
}
