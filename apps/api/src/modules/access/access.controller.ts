import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CheckInSchema, PERMISSIONS, type CheckAccessResponse, type CheckInInput, type CheckInResponse } from '@shapeiro/contracts';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { TurnstileService } from '../turnstile/turnstile.service';
import { AccessService } from './access.service';

@ApiTags('access')
@ApiBearerAuth()
@Controller('access')
export class AccessController {
  constructor(private readonly access: AccessService, private readonly turnstiles: TurnstileService) {}

  @Get('members/:memberId')
  @RequirePermissions(PERMISSIONS.ACCESS_READ)
  @ApiOperation({ summary: 'Pode entrar? (unidade ativa do cabeçalho x-unit-id), sem registrar' })
  check(@Param('memberId') memberId: string, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser): Promise<CheckAccessResponse> {
    return this.access.check(tenant.organizationId, user, memberId, tenant.unitId);
  }

  @Post('check-in')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.ACCESS_CHECKIN)
  @ApiOperation({ summary: 'Check-in na unidade ativa; negado só entra com liberação manual' })
  async checkIn(@Body(new ZodValidationPipe(CheckInSchema)) body: CheckInInput, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<CheckInResponse> {
    const result = await this.access.checkIn(tenant.organizationId, user, tenant.unitId, body,
      { requestId: req.requestId, ipAddress: req.ip, userAgent: req.headers['user-agent'] });
    if (!result.checkedIn) return result;
    // Liberou no balcão: a catraca abre junto. Se ela estiver fora do ar, o check-in vale do mesmo jeito.
    const turnstile = await this.turnstiles.releaseAfterDeskCheckIn(tenant.organizationId, body.memberId, user.userId);
    return turnstile ? { ...result, turnstile } : result;
  }
}
