import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';

export interface AccessTokenPayload {
  sub: string;
  orgId: string;
  sid: string;
  iat?: number;
  exp?: number;
}

/** Token do app do aluno: outro segredo (derivado) e outra audiência; nunca vale na API da equipe. */
export interface MemberAccessTokenPayload {
  sub: string; // id da conta do app
  mid: string; // id do aluno
  orgId: string;
  sid: string; // família da sessão
  iat?: number;
  exp?: number;
}

export const MEMBER_TOKEN_AUDIENCE = 'shapeiro-member-app';

export interface SignedAccessToken {
  token: string;
  expiresAt: Date;
}

export interface GeneratedRefreshToken {
  rawToken: string;
  tokenHash: string;
  expiresAt: Date;
}

const DEFAULT_ACCESS_TTL_SECONDS = 15 * 60; // 15 minutos
const MAX_ACCESS_TTL_SECONDS = 15 * 60; // Política SECURITY.md: <= 15m
const DEFAULT_REFRESH_TTL_DAYS = 30;

export function parseDurationToSeconds(raw: string | undefined, fallbackSeconds: number): number {
  if (!raw) {
    return fallbackSeconds;
  }
  const trimmed = raw.trim();
  const match = /^(\d+)(s|m|h|d)?$/i.exec(trimmed);
  if (!match) {
    return fallbackSeconds;
  }
  const value = Number(match[1]);
  const unit = (match[2] ?? 's').toLowerCase();
  if (!Number.isFinite(value) || value <= 0) {
    return fallbackSeconds;
  }
  switch (unit) {
    case 's':
      return value;
    case 'm':
      return value * 60;
    case 'h':
      return value * 3600;
    case 'd':
      return value * 86400;
    default:
      return fallbackSeconds;
  }
}

@Injectable()
export class TokenService {
  private readonly accessSecret: string;
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlDays: number;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService?: ConfigService,
  ) {
    const secret =
      this.configService?.get<string>('JWT_ACCESS_SECRET') ??
      process.env.JWT_ACCESS_SECRET;

    if (!secret || secret.length < 32) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error(
          'JWT_ACCESS_SECRET deve estar definido com pelo menos 32 caracteres em produção.',
        );
      }
      // Segredo efêmero em memória apenas para dev/test quando variável de ambiente não está definida
      this.accessSecret = randomBytes(32).toString('hex');
    } else {
      this.accessSecret = secret;
    }

    const configuredAccessTtl =
      this.configService?.get<string>('JWT_ACCESS_TTL') ??
      this.configService?.get<string>('JWT_ACCESS_EXPIRES_IN') ??
      process.env.JWT_ACCESS_TTL ??
      process.env.JWT_ACCESS_EXPIRES_IN;

    const parsedSeconds = parseDurationToSeconds(
      configuredAccessTtl,
      DEFAULT_ACCESS_TTL_SECONDS,
    );
    this.accessTtlSeconds = Math.min(parsedSeconds, MAX_ACCESS_TTL_SECONDS);

    const configuredRefreshDays = Number(
      this.configService?.get<string>('JWT_REFRESH_TTL_DAYS') ??
        process.env.JWT_REFRESH_TTL_DAYS ??
        DEFAULT_REFRESH_TTL_DAYS,
    );
    this.refreshTtlDays =
      Number.isFinite(configuredRefreshDays) &&
      configuredRefreshDays >= 1 &&
      configuredRefreshDays <= 90
        ? configuredRefreshDays
        : DEFAULT_REFRESH_TTL_DAYS;
  }

  async signAccessToken(payload: Omit<AccessTokenPayload, 'iat' | 'exp'>): Promise<SignedAccessToken> {
    const nowMs = Date.now();
    const token = await this.jwtService.signAsync(payload, {
      secret: this.accessSecret,
      algorithm: 'HS256',
      expiresIn: this.accessTtlSeconds,
      // jti único: tokens emitidos no mesmo segundo para a mesma sessão (ex.: rotação) nunca colidem.
      jwtid: randomUUID(),
    });

    return {
      token,
      expiresAt: new Date(nowMs + this.accessTtlSeconds * 1000),
    };
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    const decoded = await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
      secret: this.accessSecret,
      algorithms: ['HS256'],
    });

    if (!decoded || typeof decoded.sub !== 'string' || typeof decoded.orgId !== 'string' || typeof decoded.sid !== 'string') {
      throw new Error('Payload JWT inválido');
    }

    return decoded;
  }

  /**
   * Segredo derivado para um uso específico (HMAC do segredo principal com o nome do uso). Um
   * segredo vazado de um uso não serve para outro, e nada novo precisa ir para o .env.
   */
  derivedSecret(purpose: string): string {
    return createHmac('sha256', this.accessSecret).update(`shapeiro:${purpose}:v1`).digest('hex');
  }

  async signMemberAccessToken(payload: Omit<MemberAccessTokenPayload, 'iat' | 'exp'>): Promise<SignedAccessToken> {
    const nowMs = Date.now();
    const token = await this.jwtService.signAsync(payload, {
      secret: this.derivedSecret('member-access'),
      algorithm: 'HS256',
      expiresIn: this.accessTtlSeconds,
      audience: MEMBER_TOKEN_AUDIENCE,
      jwtid: randomUUID(),
    });
    return { token, expiresAt: new Date(nowMs + this.accessTtlSeconds * 1000) };
  }

  async verifyMemberAccessToken(token: string): Promise<MemberAccessTokenPayload> {
    const decoded = await this.jwtService.verifyAsync<MemberAccessTokenPayload>(token, {
      secret: this.derivedSecret('member-access'),
      algorithms: ['HS256'],
      audience: MEMBER_TOKEN_AUDIENCE,
    });
    if (!decoded || typeof decoded.sub !== 'string' || typeof decoded.mid !== 'string'
      || typeof decoded.orgId !== 'string' || typeof decoded.sid !== 'string') {
      throw new Error('Payload JWT inválido');
    }
    return decoded;
  }

  generateRefreshToken(now = new Date()): GeneratedRefreshToken {
    const rawToken = randomBytes(48).toString('base64url');
    const tokenHash = this.hashRefreshToken(rawToken);
    const expiresAt = new Date(now.getTime() + this.refreshTtlDays * 24 * 60 * 60 * 1000);

    return {
      rawToken,
      tokenHash,
      expiresAt,
    };
  }

  hashRefreshToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  getRefreshTtlMs(): number {
    return this.refreshTtlDays * 24 * 60 * 60 * 1000;
  }
}
