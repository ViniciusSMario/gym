import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MEMBER_REFRESH_COOKIE_NAME, REFRESH_TOKEN_COOKIE_NAME } from '../../modules/auth/auth.constants';
import { ApiException } from '../exceptions/api.exception';
import type { RequestWithContext } from '../types/request-context';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function normalizeOrigin(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

function hasSessionCookie(request: RequestWithContext): boolean {
  return [REFRESH_TOKEN_COOKIE_NAME, MEMBER_REFRESH_COOKIE_NAME].some((name) => {
    if (request.cookies && Boolean(request.cookies[name])) return true;
    const rawCookie = request.headers?.cookie;
    return typeof rawCookie === 'string' && rawCookie.includes(`${name}=`);
  });
}

/**
 * Proteção anti-CSRF para rotas baseadas em cookie (ex.: /auth/refresh, /auth/logout) [T07].
 * - Bloqueia `sec-fetch-site: cross-site` com 403.
 * - Valida `Origin` e `Referer` contra `CORS_ORIGINS` sempre que presentes.
 * - Em requisições mutáveis com cookie de sessão, exige `Origin`/`Referer` válido ou header anti-CSRF explícito.
 */
@Injectable()
export class CsrfOriginGuard implements CanActivate {
  private readonly allowedOrigins: Set<string>;

  constructor(private readonly configService?: ConfigService) {
    const raw =
      this.configService?.get<string>('CORS_ORIGINS') ??
      process.env.CORS_ORIGINS ??
      'http://localhost:3000';

    const origins = raw
      .split(',')
      .map((item) => normalizeOrigin(item.trim()))
      .filter((item): item is string => Boolean(item));

    this.allowedOrigins = new Set(origins);
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const headers = request.headers ?? {};

    const secFetchSite = headers['sec-fetch-site'];
    if (
      typeof secFetchSite === 'string' &&
      secFetchSite.trim().toLowerCase() === 'cross-site'
    ) {
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        'FORBIDDEN',
        'Requisição cross-site bloqueada pela política anti-CSRF.',
      );
    }

    const originHeader = headers.origin;
    const refererHeader = headers.referer;
    let verifiedByOriginOrReferer = false;

    if (typeof originHeader === 'string' && originHeader.trim().length > 0) {
      const normalized = normalizeOrigin(originHeader.trim());
      if (!normalized || !this.allowedOrigins.has(normalized)) {
        throw new ApiException(
          HttpStatus.FORBIDDEN,
          'FORBIDDEN',
          'Origem não autorizada para esta operação.',
        );
      }
      verifiedByOriginOrReferer = true;
    } else if (typeof refererHeader === 'string' && refererHeader.trim().length > 0) {
      const normalized = normalizeOrigin(refererHeader.trim());
      if (!normalized || !this.allowedOrigins.has(normalized)) {
        throw new ApiException(
          HttpStatus.FORBIDDEN,
          'FORBIDDEN',
          'Referer não autorizado para esta operação.',
        );
      }
      verifiedByOriginOrReferer = true;
    }

    const method = (request.method || 'GET').toUpperCase();
    if (MUTATING_METHODS.has(method) && hasSessionCookie(request) && !verifiedByOriginOrReferer) {
      const antiCsrfHeader = headers['x-csrf-token'] ?? headers['x-requested-with'];
      const hasExplicitCsrfHeader =
        typeof antiCsrfHeader === 'string' && antiCsrfHeader.trim().length > 0;

      if (!hasExplicitCsrfHeader) {
        throw new ApiException(
          HttpStatus.FORBIDDEN,
          'FORBIDDEN',
          'Cabeçalho Origin, Referer ou token anti-CSRF obrigatório para mutações com cookie de sessão.',
        );
      }
    }

    return true;
  }
}
