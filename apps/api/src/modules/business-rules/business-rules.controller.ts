import { Body, Controller, Get, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS, RestoreBusinessRulesSchema, UpdateBusinessRuleSettingsSchema,
  type BusinessRuleHistoryResponse, type BusinessRulesView, type RestoreBusinessRulesInput,
} from '@shapeiro/contracts';
import { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { AllowAuthenticated, RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { BusinessRulesService } from './business-rules.service';

const HistoryQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(500).optional() }).strict();

function meta(req: RequestWithContext) {
  return { requestId: req.requestId, ipAddress: req.ip, userAgent: req.headers['user-agent'] };
}

@ApiTags('business-rules')
@ApiBearerAuth()
@Controller('business-rules')
export class BusinessRulesController {
  constructor(private readonly rules: BusinessRulesService) {}

  @Get()
  @AllowAuthenticated()
  @ApiOperation({ summary: 'Regras em vigor (academia → fábrica), padrão de fábrica e origem de cada valor' })
  view(@CurrentTenant() tenant: TenantContext): Promise<BusinessRulesView> {
    return this.rules.view(tenant.organizationId);
  }

  @Put()
  @RequirePermissions(PERMISSIONS.RULES_MANAGE)
  @ApiOperation({ summary: 'Altera regras da academia, com histórico' })
  update(@Body(new ZodValidationPipe(UpdateBusinessRuleSettingsSchema)) body: z.infer<typeof UpdateBusinessRuleSettingsSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<BusinessRulesView> {
    return this.rules.update(tenant.organizationId, user, body.settings, meta(req));
  }

  @Post('restore')
  @RequirePermissions(PERMISSIONS.RULES_MANAGE)
  @ApiOperation({ summary: 'Volta regras ao padrão de fábrica' })
  restore(@Body(new ZodValidationPipe(RestoreBusinessRulesSchema)) body: RestoreBusinessRulesInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<BusinessRulesView> {
    return this.rules.restore(tenant.organizationId, user, body.keys, meta(req));
  }

  @Get('history')
  @RequirePermissions(PERMISSIONS.AUDIT_READ)
  @ApiOperation({ summary: 'Histórico imutável das alterações de regras' })
  history(@Query(new ZodValidationPipe(HistoryQuerySchema)) query: z.infer<typeof HistoryQuerySchema>,
    @CurrentTenant() tenant: TenantContext): Promise<BusinessRuleHistoryResponse> {
    return this.rules.history(tenant.organizationId, query.limit);
  }
}
