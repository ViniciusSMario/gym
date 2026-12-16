import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { LoginResponse } from '@shapeiro/contracts';
import type { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { RequestWithContext } from '../../common/types/request-context';
import { buildRefreshCookieOptions, REFRESH_TOKEN_COOKIE_NAME } from '../auth/auth.constants';
import { AuthService } from '../auth/auth.service';
import { TokenService } from '../auth/token.service';
import { OnboardingRequestSchema, type OnboardingRequest, type OnboardingStatus } from './onboarding.schema';
import { OnboardingService } from './onboarding.service';

@ApiTags('onboarding')
@Controller('onboarding')
export class OnboardingController {
  constructor(
    private readonly onboarding: OnboardingService,
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
  ) {}

  @Public()
  @Get('status')
  @ApiOperation({ summary: 'Indica se o primeiro acesso ainda está disponível (nenhuma organização criada)' })
  @ApiOkResponse({ description: '{ required: boolean }' })
  status(): Promise<OnboardingStatus> {
    return this.onboarding.status();
  }

  @Public()
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Primeiro acesso: cria academia + unidade principal + dono + papéis e módulos padrão e já autentica o dono',
  })
  @ApiCreatedResponse({ description: 'Sessão do dono (mesmo formato do login) + cookie HttpOnly de refresh' })
  @ApiConflictResponse({ description: 'Primeiro acesso já concluído (existe organização)' })
  async onboard(
    @Body(new ZodValidationPipe(OnboardingRequestSchema)) body: OnboardingRequest,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const meta = { requestId: req.requestId, ipAddress: req.ip, userAgent: req.headers['user-agent'] };
    const created = await this.onboarding.onboard(body, meta);
    const session = await this.authService.login(
      { email: body.owner.email, password: body.owner.password, organizationSlug: created.organizationSlug },
      meta,
    );
    res.cookie(
      REFRESH_TOKEN_COOKIE_NAME,
      session.tokens.refreshToken,
      buildRefreshCookieOptions(this.tokenService.getRefreshTtlMs()),
    );
    // Refresh token só no cookie HttpOnly, como no login [T03]
    const { refreshToken: _omitted, ...tokens } = session.tokens;
    return { ...session, tokens };
  }
}
