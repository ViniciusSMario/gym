import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCookieAuth,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  LoginRequest,
  LoginRequestSchema,
  LoginResponse,
  LogoutRequest,
  LogoutRequestSchema,
  LogoutResponse,
  RefreshTokenResponse,
  SessionResponse,
  SessionResponseSchema,
  TENANT_HEADERS, ChangeOwnPasswordSchema, type ChangeOwnPasswordInput } from '@shapeiro/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AllowAuthenticated } from '../../common/decorators/require-permissions.decorator';
import { ApiException } from '../../common/exceptions/api.exception';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type {
  AuthenticatedUser,
  RequestWithContext,
  TenantContext,
} from '../../common/types/request-context';
import {
  buildClearRefreshCookieOptions,
  buildRefreshCookieOptions,
  REFRESH_TOKEN_COOKIE_NAME,
} from './auth.constants';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';

/** Tamanho máximo aceito para o refresh token opaco (emitido com 64 caracteres base64url). */
const MAX_REFRESH_TOKEN_LENGTH = 512;

/** Body de POST /auth/refresh: token opcional (cliente sem cookie) e nenhuma chave extra. */
export const RefreshWithCookieBodySchema = z.object({
  refreshToken: z.string().min(1).max(MAX_REFRESH_TOKEN_LENGTH).optional(),
});

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: { limit: 5, ttl: 60_000 },
    loginIp: { limit: 20, ttl: 60_000 },
  })
  @ApiOperation({
    summary: 'Autentica usuário e emite access token JWT + cookie HttpOnly de refresh',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', format: 'email' },
        password: { type: 'string', minLength: 8 },
        organizationSlug: { type: 'string' },
      },
    },
  })
  @ApiOkResponse({ description: 'Sessão autenticada com tokens e perfil SessionUser' })
  @ApiUnauthorizedResponse({ description: 'Credenciais inválidas' })
  async login(
    @Body(new ZodValidationPipe(LoginRequestSchema)) body: LoginRequest,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const result = await this.authService.login(body, {
      requestId: req.requestId,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.cookie(
      REFRESH_TOKEN_COOKIE_NAME,
      result.tokens.refreshToken,
      buildRefreshCookieOptions(this.tokenService.getRefreshTtlMs()),
    );

    // Não expõe o refreshToken no JSON: ele é entregue somente via cookie HttpOnly [T03]
    const { refreshToken: _omitted, ...tokens } = result.tokens;
    return { ...result, tokens };
  }

  @Public()
  @UseGuards(CsrfOriginGuard)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: { limit: 20, ttl: 60_000 },
    refreshIp: { limit: 120, ttl: 60_000 },
  })
  @ApiCookieAuth(REFRESH_TOKEN_COOKIE_NAME)
  @ApiOperation({
    summary:
      'Rotaciona refresh token (cookie HttpOnly ou body), com detecção de reuso e revogação em cascata da família',
  })
  @ApiOkResponse({ description: 'Novo par de tokens e SessionUser atualizado' })
  @ApiUnauthorizedResponse({ description: 'Refresh token inválido, expirado ou revogado' })
  async refresh(
    @Body() body: Record<string, unknown> | undefined,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RefreshTokenResponse> {
    const rawCookie: unknown = req.cookies?.[REFRESH_TOKEN_COOKIE_NAME];
    const usedHttpOnlyCookie = rawCookie !== undefined && rawCookie !== '';
    // cookie-parser converte cookies `j:{...}` em objeto: só aceita string de tamanho válido.
    const cookieToken =
      typeof rawCookie === 'string' && rawCookie.length <= MAX_REFRESH_TOKEN_LENGTH
        ? rawCookie
        : undefined;

    // Validação estrita do body sempre (chaves extras/tipos inválidos => 400) [T05].
    // Token ausente (sem cookie e sem body.refreshToken) não é erro de formato: é sessão
    // ausente => 401, para o cliente tratar como "não autenticado" e não como falha de rede.
    const parsedBody = new ZodValidationPipe(RefreshWithCookieBodySchema).transform(body ?? {});
    const rawToken = usedHttpOnlyCookie ? cookieToken : parsedBody.refreshToken;
    if (!rawToken) {
      if (usedHttpOnlyCookie) {
        res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, buildClearRefreshCookieOptions());
      }
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'TOKEN_INVALID',
        'Refresh token ausente ou inválido.',
      );
    }

    try {
      const result = await this.authService.refresh(rawToken, {
        requestId: req.requestId,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });

      res.cookie(
        REFRESH_TOKEN_COOKIE_NAME,
        result.tokens.refreshToken,
        buildRefreshCookieOptions(this.tokenService.getRefreshTtlMs()),
      );

      if (usedHttpOnlyCookie) {
        const { refreshToken: _omitted, ...tokens } = result.tokens;
        return { ...result, tokens };
      }

      return result;
    } catch (error) {
      res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, buildClearRefreshCookieOptions());
      throw error;
    }
  }

  @Public()
  @UseGuards(CsrfOriginGuard)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiCookieAuth(REFRESH_TOKEN_COOKIE_NAME)
  @ApiOperation({ summary: 'Revoga a sessão ativa e limpa o cookie de refresh' })
  @ApiOkResponse({ description: 'Sessão encerrada com sucesso' })
  async logout(
    @Body() rawBody: Record<string, unknown> | undefined,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LogoutResponse> {
    const parsed: LogoutRequest = new ZodValidationPipe(LogoutRequestSchema).transform(
      rawBody ?? {},
    );
    const cookieToken = req.cookies?.[REFRESH_TOKEN_COOKIE_NAME];

    // Se o cliente enviou Bearer válido junto ao logout (ex.: revokeAllSessions), extrai contexto mínimo
    let authUser: AuthenticatedUser | undefined = req.user;
    if (
      !authUser &&
      typeof req.headers.authorization === 'string' &&
      req.headers.authorization.startsWith('Bearer ')
    ) {
      try {
        const payload = await this.tokenService.verifyAccessToken(
          req.headers.authorization.slice(7).trim(),
        );
        authUser = {
          userId: payload.sub,
          organizationId: payload.orgId,
          sessionFamilyId: payload.sid,
          roleId: '',
          roleCode: '',
          roleName: '',
          permissions: [],
          allUnitsAccess: false,
          accessibleUnitIds: [],
          unitRoleOverrides: {},
        };
      } catch {
        // Logout continua usando refresh token/cookie mesmo se access token já expirou
      }
    }

    const result = await this.authService.logout(
      {
        refreshToken: cookieToken || parsed.refreshToken,
        revokeAllSessions: parsed.revokeAllSessions,
        user: authUser,
      },
      {
        requestId: req.requestId,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      },
    );

    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, buildClearRefreshCookieOptions());
    return result;
  }

  @Post('password')
  @AllowAuthenticated()
  @ApiBearerAuth()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Troca a própria senha (confere a atual) e encerra as outras sessões' })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body(new ZodValidationPipe(ChangeOwnPasswordSchema)) body: ChangeOwnPasswordInput,
    @Req() req: RequestWithContext,
  ): Promise<void> {
    if (!user) throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Sessão autenticada não encontrada.');
    await this.authService.changeOwnPassword(user, body, { requestId: req.requestId, ipAddress: req.ip, userAgent: req.headers['user-agent'] });
  }

  @Get('me')
  @AllowAuthenticated()
  @ApiBearerAuth()
  @ApiHeader({
    name: TENANT_HEADERS.UNIT_ID,
    required: false,
    description: 'Unidade ativa opcional validada contra a organização do usuário',
  })
  @ApiOperation({
    summary: 'Retorna a sessão atual (SessionUser) incluindo singleUnitMode',
  })
  @ApiOkResponse({ description: 'Contrato SessionResponse com SessionUser' })
  @ApiUnauthorizedResponse({ description: 'Não autenticado' })
  async me(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @CurrentTenant() tenant: TenantContext | undefined,
  ): Promise<SessionResponse> {
    if (!user || !tenant) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Sessão autenticada não encontrada.',
      );
    }

    const sessionUser = await this.authService.getSessionUser(
      tenant.organizationId,
      user.userId,
      tenant.unitId,
    );

    return SessionResponseSchema.parse({ user: sessionUser });
  }
}
