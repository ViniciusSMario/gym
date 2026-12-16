import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CreatePlanSchema, PERMISSIONS, UpdatePlanSchema, type CreatePlanInput, type Plan, type PlanListResponse, type UpdatePlanInput,
} from '@shapeiro/contracts';
import { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { metaOf } from '../members/members.controller';
import { PlansService } from './plans.service';

const ListQuerySchema = z.object({
  unitId: z.string().min(1).max(64).optional(),
  includeInactive: z.enum(['true', 'false']).optional(),
});

@ApiTags('plans')
@ApiBearerAuth()
@Controller('plans')
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PLANS_READ)
  @ApiOperation({ summary: 'Lista planos; com unitId, só os vendidos na unidade' })
  list(@Query(new ZodValidationPipe(ListQuerySchema)) query: z.infer<typeof ListQuerySchema>,
    @CurrentTenant() tenant: TenantContext): Promise<PlanListResponse> {
    return this.plans.list(tenant.organizationId, { unitId: query.unitId, includeInactive: query.includeInactive === 'true' });
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PLANS_WRITE)
  @ApiOperation({ summary: 'Cria plano (valores em centavos)' })
  create(@Body(new ZodValidationPipe(CreatePlanSchema)) body: CreatePlanInput, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Plan> {
    return this.plans.create(tenant.organizationId, user, body, metaOf(req));
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.PLANS_WRITE)
  @ApiOperation({ summary: 'Atualiza plano; assinaturas já vendidas mantêm o preço' })
  update(@Param('id') id: string, @Body(new ZodValidationPipe(UpdatePlanSchema)) body: UpdatePlanInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Plan> {
    return this.plans.update(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.PLANS_DELETE)
  @ApiOperation({ summary: 'Remove plano (lógico)' })
  async remove(@Param('id') id: string, @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<void> {
    await this.plans.remove(tenant.organizationId, user, id, metaOf(req));
  }
}
