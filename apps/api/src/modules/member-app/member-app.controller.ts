import {
  Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Param, Post, Put, Query, Req, Res, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  LogWorkoutSessionSchema, MemberActivateSchema, MemberBookClassSchema, MemberCertificateUploadSchema, SignMemberContractSchema, MemberChangePasswordSchema, MemberLoginSchema, PERMISSIONS, ResolveCheckinCodeSchema, WodListQuerySchema,
  type CheckinCode, type MannequinLook, type MemberAccount, type MemberBookClassInput, type MemberCertificates, type MemberChangePasswordInput, type MemberContract, type MemberCheckInStatus, type MemberClassesResponse, type MemberAppAccess, type MemberAppInviteResponse, type MemberAppProgress, type MemberAuthResponse,
  type MemberInviteInfo, type MemberProfile, type MemberToday, type MemberWod, type ResolvedCheckinCode, type WodListResponse,
  type WorkoutSession, type WorkoutSessionListResponse,
} from '@shapeiro/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ApiException } from '../../common/exceptions/api.exception';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedMember, AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { buildMemberRefreshCookieOptions, MEMBER_REFRESH_COOKIE_NAME } from '../auth/auth.constants';
import { TokenService } from '../auth/token.service';
import { metaOf } from '../members/members.controller';
import { CertificatesService } from '../certificates/certificates.service';
import { ContractsService } from '../contracts/contracts.service';
import { CurrentMember, MemberAuthGuard } from './member-auth.guard';
import { MemberAppService, type IssuedMemberSession } from './member-app.service';
import { RequireModule } from '../../common/guards/module-enabled.guard';

const TokenQuerySchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/, 'Link de acesso inválido.') }).strict();
const SessionsQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) }).strict();
const ObjectBodySchema = z.record(z.unknown());

/** Login do aluno. Rotas públicas para a equipe (o JWT da equipe não entra aqui), com Origin conferido. */
@ApiTags('member-app')
@Public()
@UseGuards(CsrfOriginGuard)
@Controller('member-app/auth')
export class MemberAuthController {
  constructor(private readonly app: MemberAppService, private readonly tokens: TokenService) {}

  private respond(res: Response, session: IssuedMemberSession): MemberAuthResponse {
    res.cookie(MEMBER_REFRESH_COOKIE_NAME, session.refreshToken, buildMemberRefreshCookieOptions(this.tokens.getRefreshTtlMs()));
    return { accessToken: session.accessToken, accessTokenExpiresAt: session.accessTokenExpiresAt, profile: session.profile };
  }

  @Get('invite')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Confere o link de ativação e mostra o nome do aluno e da academia' })
  invite(@Query(new ZodValidationPipe(TokenQuerySchema)) query: z.output<typeof TokenQuerySchema>): Promise<MemberInviteInfo> {
    return this.app.inviteInfo(query.token);
  }

  @Post('activate')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Ativa o acesso com o link do convite: escolhe e-mail e senha e já entra' })
  async activate(@Body(new ZodValidationPipe(MemberActivateSchema)) body: z.output<typeof MemberActivateSchema>,
    @Req() req: RequestWithContext, @Res({ passthrough: true }) res: Response): Promise<MemberAuthResponse> {
    return this.respond(res, await this.app.activate(body, metaOf(req)));
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 }, loginIp: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Entra no app do aluno (cookie HttpOnly de renovação + token curto)' })
  async login(@Body(new ZodValidationPipe(MemberLoginSchema)) body: z.output<typeof MemberLoginSchema>,
    @Req() req: RequestWithContext, @Res({ passthrough: true }) res: Response): Promise<MemberAuthResponse> {
    return this.respond(res, await this.app.login(body, metaOf(req)));
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60_000 }, refreshIp: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'Renova a sessão (troca o cookie; reuso derruba a sessão)' })
  async refresh(@Req() req: RequestWithContext, @Res({ passthrough: true }) res: Response): Promise<MemberAuthResponse> {
    const raw = req.cookies?.[MEMBER_REFRESH_COOKIE_NAME];
    if (typeof raw !== 'string' || !raw || raw.length > 512) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Entre no app para continuar.');
    }
    try {
      return this.respond(res, await this.app.refresh(raw, metaOf(req)));
    } catch (error) {
      res.clearCookie(MEMBER_REFRESH_COOKIE_NAME, buildMemberRefreshCookieOptions());
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Sai do app (encerra a sessão deste aparelho)' })
  async logout(@Req() req: RequestWithContext, @Res({ passthrough: true }) res: Response): Promise<void> {
    const raw = req.cookies?.[MEMBER_REFRESH_COOKIE_NAME];
    await this.app.logout(typeof raw === 'string' && raw.length <= 512 ? raw : null);
    res.clearCookie(MEMBER_REFRESH_COOKIE_NAME, buildMemberRefreshCookieOptions());
  }
}

/** Telas do app: só com o token do aluno, e sempre sobre ele mesmo. */
@ApiTags('member-app')
@ApiBearerAuth()
@Public()
// O guard do módulo vem depois do guard do aluno (precisa da sessão para saber a academia).
@RequireModule('portals')
@UseGuards(MemberAuthGuard)
@Controller('member-app')
export class MemberAppController {
  constructor(private readonly app: MemberAppService, private readonly contracts: ContractsService, private readonly certificates: CertificatesService) {}

  @Get('me')
  me(@CurrentMember() member: AuthenticatedMember): Promise<MemberProfile> {
    return this.app.profile(member);
  }

  @Get('today')
  @ApiOperation({ summary: 'Treino do dia, treino sugerido, semana e WODs de hoje' })
  today(@CurrentMember() member: AuthenticatedMember): Promise<MemberToday> {
    return this.app.today(member);
  }

  @RequireModule('workouts')
  @Get('workout-sessions')
  sessions(@CurrentMember() member: AuthenticatedMember,
    @Query(new ZodValidationPipe(SessionsQuerySchema)) query: z.output<typeof SessionsQuerySchema>): Promise<WorkoutSessionListResponse> {
    return this.app.sessions(member, query.limit);
  }

  @RequireModule('workouts')
  @Post('workout-sessions')
  @ApiOperation({ summary: 'O aluno registra o treino que fez (só na própria ficha ativa)' })
  logSession(@CurrentMember() member: AuthenticatedMember, @Req() req: RequestWithContext,
    @Body(new ZodValidationPipe(LogWorkoutSessionSchema)) body: z.output<typeof LogWorkoutSessionSchema>): Promise<WorkoutSession> {
    return this.app.logSession(member, body, metaOf(req));
  }

  @RequireModule('schedule')
  @Get('classes')
  @ApiOperation({ summary: 'Aulas com reserva aberta, vagas e as reservas do próprio aluno' })
  classes(@CurrentMember() member: AuthenticatedMember): Promise<MemberClassesResponse> {
    return this.app.classes(member);
  }

  @RequireModule('schedule')
  @Post('class-bookings')
  @ApiOperation({ summary: 'O aluno reserva a própria vaga (mesmas regras da recepção, até a aula começar)' })
  bookClass(@CurrentMember() member: AuthenticatedMember, @Req() req: RequestWithContext,
    @Body(new ZodValidationPipe(MemberBookClassSchema)) body: MemberBookClassInput): Promise<MemberClassesResponse> {
    return this.app.bookClass(member, body, metaOf(req));
  }

  @RequireModule('schedule')
  @Post('class-bookings/:id/cancel')
  @ApiOperation({ summary: 'O aluno cancela a própria reserva' })
  cancelClass(@CurrentMember() member: AuthenticatedMember, @Param('id') id: string, @Req() req: RequestWithContext): Promise<MemberClassesResponse> {
    return this.app.cancelClass(member, id, metaOf(req));
  }

  @Get('account')
  @ApiOperation({ summary: 'Plano, mensalidades e contato do próprio aluno' })
  account(@CurrentMember() member: AuthenticatedMember): Promise<MemberAccount> {
    return this.app.account(member);
  }

  @Post('charges/:id/pix-notice')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'O aluno avisa que pagou por Pix (a recepção confere e dá baixa)' })
  pixNotice(@CurrentMember() member: AuthenticatedMember, @Param('id') id: string, @Req() req: RequestWithContext): Promise<MemberAccount> {
    return this.app.pixNotice(member, id, metaOf(req));
  }

  @Get('contract')
  @ApiOperation({ summary: 'Contrato do próprio aluno: o texto para aceitar e os já assinados' })
  contract(@CurrentMember() member: AuthenticatedMember): Promise<MemberContract> {
    return this.contracts.forMember(member.organizationId, member.memberId);
  }

  @Post('contract/sign')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Aceita o contrato lido (o texto precisa ser o mesmo; menor de idade: assina o responsável)' })
  signContract(@CurrentMember() member: AuthenticatedMember, @Req() req: RequestWithContext,
    @Body(new ZodValidationPipe(SignMemberContractSchema)) body: z.output<typeof SignMemberContractSchema>): Promise<MemberContract> {
    return this.contracts.sign(member.organizationId, member.memberId, body, metaOf(req));
  }

  @Get('certificate')
  @ApiOperation({ summary: 'Atestados do próprio aluno e a situação deles' })
  certificate(@CurrentMember() member: AuthenticatedMember): Promise<MemberCertificates> {
    return this.certificates.forMember(member.organizationId, member.memberId);
  }

  @Post('certificate')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'O aluno envia a foto ou o PDF do atestado (cru no corpo) para a equipe conferir' })
  sendCertificate(@CurrentMember() member: AuthenticatedMember, @Req() req: RequestWithContext, @Headers('content-type') type: string | undefined,
    @Query(new ZodValidationPipe(MemberCertificateUploadSchema)) query: z.output<typeof MemberCertificateUploadSchema>): Promise<MemberCertificates> {
    return this.certificates.sendFromMember(member.organizationId, member.memberId, query.issuedOn, type, req.body, metaOf(req));
  }

  @Post('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Troca a própria senha e encerra os outros aparelhos' })
  async changePassword(@CurrentMember() member: AuthenticatedMember, @Req() req: RequestWithContext,
    @Body(new ZodValidationPipe(MemberChangePasswordSchema)) body: MemberChangePasswordInput): Promise<void> {
    await this.app.changePassword(member, body, metaOf(req));
  }

  @Get('progress')
  progress(@CurrentMember() member: AuthenticatedMember): Promise<MemberAppProgress> {
    return this.app.progress(member);
  }

  @Get('wods')
  wods(@CurrentMember() member: AuthenticatedMember,
    @Query(new ZodValidationPipe(WodListQuerySchema)) query: z.output<typeof WodListQuerySchema>): Promise<WodListResponse> {
    return this.app.wods(member, query.from, query.to);
  }

  @Get('wods/:id')
  wod(@CurrentMember() member: AuthenticatedMember, @Param('id') id: string): Promise<MemberWod> {
    return this.app.wod(member, id);
  }

  @Put('wods/:id/result')
  @ApiOperation({ summary: 'O aluno lança o próprio resultado (até 7 dias depois do WOD)' })
  saveResult(@CurrentMember() member: AuthenticatedMember, @Param('id') id: string, @Req() req: RequestWithContext,
    @Body(new ZodValidationPipe(ObjectBodySchema)) body: Record<string, unknown>): Promise<MemberWod> {
    return this.app.saveWodResult(member, id, body as never, metaOf(req));
  }

  @Put('mannequin-look')
  @ApiOperation({ summary: 'O aluno escolhe a aparência do manequim (pele, roupa e cores)' })
  saveMannequinLook(@CurrentMember() member: AuthenticatedMember,
    @Body(new ZodValidationPipe(ObjectBodySchema)) body: Record<string, unknown>): Promise<MannequinLook> {
    return this.app.saveMannequinLook(member, body);
  }

  @Get('checkin-status')
  @ApiOperation({ summary: 'Entrada de hoje e se ela é exigida para registrar o treino (o app consulta enquanto mostra o QR)' })
  checkInStatus(@CurrentMember() member: AuthenticatedMember): Promise<MemberCheckInStatus> {
    return this.app.checkInStatus(member);
  }

  @Get('checkin-code')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'QR de check-in (vale 60 segundos)' })
  checkinCode(@CurrentMember() member: AuthenticatedMember): CheckinCode {
    return this.app.checkinCode(member);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Sai do app pelo token (encerra a sessão deste aparelho)' })
  async logout(@CurrentMember() member: AuthenticatedMember): Promise<void> {
    await this.app.logout(null, member);
  }
}

/** Equipe: liberar/revogar o acesso do aluno e ler o QR na recepção. */
@ApiTags('member-app')
@ApiBearerAuth()
@Controller()
export class MemberAppStaffController {
  constructor(private readonly app: MemberAppService) {}

  @Get('members/:memberId/app-access')
  @RequirePermissions(PERMISSIONS.MEMBERS_READ)
  access(@CurrentTenant() tenant: TenantContext, @Param('memberId') memberId: string): Promise<MemberAppAccess> {
    return this.app.access(tenant.organizationId, memberId);
  }

  @RequireModule('portals')
  @Post('members/:memberId/app-access/invite')
  @RequirePermissions(PERMISSIONS.MEMBERS_WRITE)
  @ApiOperation({ summary: 'Gera o link de ativação do app (vale 7 dias; o anterior deixa de valer)' })
  invite(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Param('memberId') memberId: string,
    @Req() req: RequestWithContext): Promise<MemberAppInviteResponse> {
    return this.app.invite(tenant.organizationId, user, memberId, metaOf(req));
  }

  @Delete('members/:memberId/app-access')
  @RequirePermissions(PERMISSIONS.MEMBERS_WRITE)
  @ApiOperation({ summary: 'Tira o acesso ao app (encerra as sessões do aluno)' })
  revoke(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Param('memberId') memberId: string,
    @Req() req: RequestWithContext): Promise<MemberAppAccess> {
    return this.app.revoke(tenant.organizationId, user, memberId, metaOf(req));
  }

  @Post('access/check-in-code')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.ACCESS_CHECKIN)
  @ApiOperation({ summary: 'Lê o QR do app do aluno e devolve quem é (o check-in segue o fluxo normal)' })
  resolve(@CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(ResolveCheckinCodeSchema)) body: z.output<typeof ResolveCheckinCodeSchema>): Promise<ResolvedCheckinCode> {
    return this.app.resolveCheckinCode(tenant.organizationId, body.code);
  }
}
