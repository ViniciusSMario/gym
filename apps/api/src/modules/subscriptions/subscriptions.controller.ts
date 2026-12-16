import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CancelSubscriptionSchema, FreezeSubscriptionSchema, PERMISSIONS, ReviewDiscountSchema, SellPlanSchema,
  UnfreezeSubscriptionSchema, type CancelSubscriptionInput, type CancelSubscriptionResponse, type FreezeResult,
  type PendingDiscountList, type ReviewDiscountInput, type SellPlanInput, type SellPlanResponse, type Subscription,
} from '@shapeiro/contracts';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { metaOf } from '../members/members.controller';
import { SubscriptionsService, type FreezeInput, type UnfreezeInput } from './subscriptions.service';

@ApiTags('subscriptions')
@ApiBearerAuth()
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subs: SubscriptionsService) {}

  @Post('sell')
  @RequirePermissions(PERMISSIONS.SUBSCRIPTIONS_WRITE)
  @ApiOperation({ summary: 'Vender plano: assinatura + matrícula + contrato numa transação (§5)' })
  sell(@Body(new ZodValidationPipe(SellPlanSchema)) body: SellPlanInput, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<SellPlanResponse> {
    return this.subs.sell(tenant.organizationId, user, body, metaOf(req));
  }

  @Get('pending-discounts')
  @RequirePermissions(PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE)
  @ApiOperation({ summary: 'Vendas com desconto acima do limite aguardando gerente/dono (§7)' })
  pending(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<PendingDiscountList> {
    return this.subs.pendingDiscounts(tenant.organizationId, user);
  }

  @Post(':id/discount-review')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE)
  @ApiOperation({ summary: 'Aprova (ativa a venda) ou rejeita (descarta a venda) o desconto' })
  review(@Param('id') id: string, @Body(new ZodValidationPipe(ReviewDiscountSchema)) body: ReviewDiscountInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Subscription> {
    return this.subs.reviewDiscount(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Post(':id/freeze')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.SUBSCRIPTIONS_WRITE)
  @ApiOperation({ summary: 'Congela; acima do limite só gerente/dono (§8)' })
  freeze(@Param('id') id: string, @Body(new ZodValidationPipe(FreezeSubscriptionSchema)) body: FreezeInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<FreezeResult> {
    return this.subs.freeze(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Post(':id/unfreeze')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.SUBSCRIPTIONS_WRITE)
  @ApiOperation({ summary: 'Descongela antes da data e devolve os dias não usados' })
  unfreeze(@Param('id') id: string, @Body(new ZodValidationPipe(UnfreezeSubscriptionSchema)) body: UnfreezeInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext) {
    return this.subs.unfreeze(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.SUBSCRIPTIONS_CANCEL)
  @ApiOperation({ summary: 'Cancela com motivo da lista da academia (§9)' })
  cancel(@Param('id') id: string, @Body(new ZodValidationPipe(CancelSubscriptionSchema)) body: CancelSubscriptionInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<CancelSubscriptionResponse> {
    return this.subs.cancel(tenant.organizationId, user, id, body, metaOf(req));
  }
}
