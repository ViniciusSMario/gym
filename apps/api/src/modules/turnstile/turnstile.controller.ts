import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AccessPersonKindSchema, CreateAccessDeviceSchema, EnrollCredentialSchema, PERMISSIONS, ReleaseTurnstileSchema, SetCardSchema, UpdateAccessDeviceSchema,
  type AccessCommandView, type AccessCredentials, type AccessDevice, type AccessPersonKind, type CreateAccessDeviceInput, type EnrollCredentialInput,
  type PairedAccessDevice, type ReleaseTurnstileInput, type SetCardInput, type TurnstileEvent, type UpdateAccessDeviceInput,
} from '@shapeiro/contracts';
import { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ApiException } from '../../common/exceptions/api.exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { TurnstileService } from './turnstile.service';

const LimitSchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) });
const KindPipe = new ZodValidationPipe(AccessPersonKindSchema);

@ApiTags('turnstiles')
@ApiBearerAuth()
@Controller('turnstiles')
export class TurnstileController {
  constructor(private readonly turnstiles: TurnstileService, private readonly config: ConfigService) {}

  /** Endereço que a ponte vai usar: o mesmo que a equipe abre no navegador. */
  private apiUrl(req: RequestWithContext): string {
    const prefix = (this.config.get<string>('API_PREFIX') || 'api/v1').replace(/^\/+|\/+$/g, '');
    const fixed = this.config.get<string>('BRIDGE_API_URL');
    if (fixed) return fixed.replace(/\/+$/, '');
    return `${req.protocol}://${req.get('host') ?? 'localhost'}/${prefix}`;
  }

  @Get()
  @RequirePermissions(PERMISSIONS.ACCESS_CHECKIN)
  @ApiOperation({ summary: 'Catracas e se estão no ar' })
  list(@CurrentTenant() t: TenantContext): Promise<{ items: AccessDevice[] }> { return this.turnstiles.list(t.organizationId); }

  @Post()
  @RequirePermissions(PERMISSIONS.ORGANIZATION_UPDATE)
  @ApiOperation({ summary: 'Cadastra a catraca e devolve o código de ligação (só desta vez)' })
  create(@Body(new ZodValidationPipe(CreateAccessDeviceSchema)) body: CreateAccessDeviceInput, @CurrentTenant() t: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<PairedAccessDevice> {
    return this.turnstiles.create(t.organizationId, t.unitId, user.userId, body, this.apiUrl(req));
  }

  @Get('events')
  @RequirePermissions(PERMISSIONS.ACCESS_READ)
  events(@Query(new ZodValidationPipe(LimitSchema)) q: { limit: number }, @CurrentTenant() t: TenantContext): Promise<{ items: TurnstileEvent[] }> {
    return this.turnstiles.events(t.organizationId, q.limit);
  }

  /** A tela acompanha o cadastro do rosto a cada segundo. */
  @Get('commands/:id')
  @RequirePermissions(PERMISSIONS.ACCESS_CHECKIN)
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  command(@Param('id') id: string, @CurrentTenant() t: TenantContext): Promise<AccessCommandView> { return this.turnstiles.command(t.organizationId, id); }

  @Get('people/:kind/:id')
  @RequirePermissions(PERMISSIONS.ACCESS_CHECKIN)
  credentials(@Param('kind', KindPipe) kind: AccessPersonKind, @Param('id') id: string, @CurrentTenant() t: TenantContext): Promise<AccessCredentials> {
    return this.turnstiles.credentials(t.organizationId, kind, id);
  }

  @Post('people/:kind/:id/enroll')
  @RequirePermissions(PERMISSIONS.ACCESS_CHECKIN)
  enroll(@Param('kind', KindPipe) kind: AccessPersonKind, @Param('id') id: string, @Body(new ZodValidationPipe(EnrollCredentialSchema)) body: EnrollCredentialInput,
    @CurrentTenant() t: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<AccessCommandView> {
    this.assertCanEdit(kind, user);
    return this.turnstiles.enroll(t.organizationId, user.userId, kind, id, body);
  }

  @Put('people/:kind/:id/card')
  @RequirePermissions(PERMISSIONS.ACCESS_CHECKIN)
  setCard(@Param('kind', KindPipe) kind: AccessPersonKind, @Param('id') id: string, @Body(new ZodValidationPipe(SetCardSchema)) body: SetCardInput,
    @CurrentTenant() t: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<AccessCredentials> {
    this.assertCanEdit(kind, user);
    return this.turnstiles.setCard(t.organizationId, user.userId, kind, id, body.cardNumber);
  }

  @Delete('people/:kind/:id')
  @RequirePermissions(PERMISSIONS.ACCESS_CHECKIN)
  removeCredentials(@Param('kind', KindPipe) kind: AccessPersonKind, @Param('id') id: string, @CurrentTenant() t: TenantContext,
    @CurrentUser() user: AuthenticatedUser): Promise<AccessCredentials> {
    this.assertCanEdit(kind, user);
    return this.turnstiles.removeCredentials(t.organizationId, user.userId, kind, id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.ORGANIZATION_UPDATE)
  update(@Param('id') id: string, @Body(new ZodValidationPipe(UpdateAccessDeviceSchema)) body: UpdateAccessDeviceInput,
    @CurrentTenant() t: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<AccessDevice> {
    return this.turnstiles.update(t.organizationId, user.userId, id, body);
  }

  @Delete(':id')
  @RequirePermissions(PERMISSIONS.ORGANIZATION_UPDATE)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string, @CurrentTenant() t: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.turnstiles.remove(t.organizationId, user.userId, id);
  }

  @Post(':id/pairing')
  @RequirePermissions(PERMISSIONS.ORGANIZATION_UPDATE)
  @ApiOperation({ summary: 'Gera outro código de ligação; o anterior para de valer' })
  pairing(@Param('id') id: string, @CurrentTenant() t: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<PairedAccessDevice> {
    return this.turnstiles.renewPairing(t.organizationId, user.userId, id, this.apiUrl(req));
  }

  @Post(':id/release')
  @RequirePermissions(PERMISSIONS.ACCESS_CHECKIN)
  @ApiOperation({ summary: 'Libera uma passagem avulsa, com nome e motivo' })
  release(@Param('id') id: string, @Body(new ZodValidationPipe(ReleaseTurnstileSchema)) body: ReleaseTurnstileInput,
    @CurrentTenant() t: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<AccessCommandView> {
    return this.turnstiles.release(t.organizationId, user.userId, id, body);
  }

  /** Recepção cuida dos alunos; rosto e cartão da equipe entram sem plano, então são só do dono. */
  private assertCanEdit(kind: AccessPersonKind, user: AuthenticatedUser): void {
    const needed = kind === 'user' ? PERMISSIONS.USERS_UPDATE : PERMISSIONS.MEMBERS_WRITE;
    if (!user.permissions.includes(needed)) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', kind === 'user' ? 'Só o dono cadastra a equipe na catraca.' : 'Você não pode mudar o cadastro do aluno.');
    }
  }
}
