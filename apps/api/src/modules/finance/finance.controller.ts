import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CancelChargeSchema, CashMovementInputSchema, CashSessionListQuerySchema, ChargeListQuerySchema, CloseCashSessionSchema,
  CreateChargeSchema, MonthlyReportQuerySchema, OpenCashSessionSchema, PERMISSIONS, ReceivePaymentSchema,
  RefundPaymentSchema, ReopenCashSessionSchema,
  type CashSession, type CashSessionDetail, type CashSessionListResponse, type Charge, type ChargeListResponse,
  type MonthlyReport, type MyCashResponse,
} from '@shapeiro/contracts';
import type { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { metaOf } from '../members/members.controller';
import { FinanceService } from './finance.service';

@ApiTags('finance')
@ApiBearerAuth()
@Controller()
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  // ---------------------------------------------------------------- mensalidades

  @Get('charges')
  @RequirePermissions(PERMISSIONS.FINANCE_WRITE)
  @ApiOperation({ summary: 'Mensalidades e cobranças (em aberto, vencidas, pagas ou todas)' })
  list(@Query(new ZodValidationPipe(ChargeListQuerySchema)) query: z.output<typeof ChargeListQuerySchema>,
    @CurrentTenant() tenant: TenantContext): Promise<ChargeListResponse> {
    return this.finance.listCharges(tenant.organizationId, tenant.unitId, query);
  }

  @Post('charges')
  @RequirePermissions(PERMISSIONS.FINANCE_WRITE)
  @ApiOperation({ summary: 'Cobrança avulsa (diária, produto, acerto)' })
  create(@Body(new ZodValidationPipe(CreateChargeSchema)) body: z.output<typeof CreateChargeSchema>, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Charge> {
    return this.finance.createCharge(tenant.organizationId, tenant.unitId, user, body, metaOf(req));
  }

  @Post('charges/:id/payments')
  @RequirePermissions(PERMISSIONS.FINANCE_WRITE)
  @ApiOperation({ summary: 'Recebe a cobrança no caixa aberto de quem recebe' })
  receive(@Param('id') id: string, @Body(new ZodValidationPipe(ReceivePaymentSchema)) body: z.output<typeof ReceivePaymentSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Charge> {
    return this.finance.receive(tenant.organizationId, tenant.unitId, user, id, body.method, metaOf(req));
  }

  @Post('charges/:id/pix-notice/dismiss')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.FINANCE_WRITE)
  @ApiOperation({ summary: 'Tira o aviso de Pix do aluno quando o pagamento não está no extrato' })
  dismissPixNotice(@Param('id') id: string, @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<Charge> {
    return this.finance.dismissPixNotice(tenant.organizationId, tenant.unitId, user, id, metaOf(req));
  }

  @Post('charges/:id/cancel')
  @RequirePermissions(PERMISSIONS.FINANCE_READ, PERMISSIONS.FINANCE_WRITE)
  @ApiOperation({ summary: 'Cancela (abona) uma cobrança em aberto, com motivo' })
  cancel(@Param('id') id: string, @Body(new ZodValidationPipe(CancelChargeSchema)) body: z.output<typeof CancelChargeSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Charge> {
    return this.finance.cancelCharge(tenant.organizationId, tenant.unitId, user, id, body.reason, metaOf(req));
  }

  @Post('payments/:id/refund')
  @RequirePermissions(PERMISSIONS.FINANCE_REFUND)
  @ApiOperation({ summary: 'Estorna um pagamento (a cobrança volta a ficar em aberto)' })
  refund(@Param('id') id: string, @Body(new ZodValidationPipe(RefundPaymentSchema)) body: z.output<typeof RefundPaymentSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Charge> {
    return this.finance.refund(tenant.organizationId, tenant.unitId, user, id, body.reason, metaOf(req));
  }

  // ---------------------------------------------------------------- caixa

  @Get('cash/me')
  @RequirePermissions(PERMISSIONS.FINANCE_WRITE)
  @ApiOperation({ summary: 'Meu caixa: o aberto (com lançamentos) e os últimos fechados' })
  myCash(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<MyCashResponse> {
    return this.finance.myCash(tenant.organizationId, tenant.unitId, user);
  }

  @Post('cash/open')
  @RequirePermissions(PERMISSIONS.FINANCE_WRITE)
  @ApiOperation({ summary: 'Abre o caixa com o fundo de troco' })
  open(@Body(new ZodValidationPipe(OpenCashSessionSchema)) body: z.output<typeof OpenCashSessionSchema>, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<MyCashResponse> {
    return this.finance.openCash(tenant.organizationId, tenant.unitId, user, body.openingCents, metaOf(req));
  }

  @Post('cash/movements')
  @RequirePermissions(PERMISSIONS.FINANCE_WRITE)
  @ApiOperation({ summary: 'Sangria ou reforço no caixa aberto' })
  movement(@Body(new ZodValidationPipe(CashMovementInputSchema)) body: z.output<typeof CashMovementInputSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<MyCashResponse> {
    return this.finance.addMovement(tenant.organizationId, tenant.unitId, user, body, metaOf(req));
  }

  @Post('cash/close')
  @RequirePermissions(PERMISSIONS.FINANCE_WRITE)
  @ApiOperation({ summary: 'Fecha o caixa com a contagem da gaveta' })
  close(@Body(new ZodValidationPipe(CloseCashSessionSchema)) body: z.output<typeof CloseCashSessionSchema>, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<{ session: CashSession; differenceCents: number }> {
    return this.finance.closeCash(tenant.organizationId, tenant.unitId, user, body.countedCents, body.note, metaOf(req));
  }

  @Get('cash-sessions')
  @RequirePermissions(PERMISSIONS.FINANCE_READ)
  @ApiOperation({ summary: 'Caixas de toda a equipe' })
  sessions(@Query(new ZodValidationPipe(CashSessionListQuerySchema)) query: z.output<typeof CashSessionListQuerySchema>,
    @CurrentTenant() tenant: TenantContext): Promise<CashSessionListResponse> {
    return this.finance.listSessions(tenant.organizationId, tenant.unitId, query);
  }

  @Get('cash-sessions/:id')
  @RequirePermissions(PERMISSIONS.FINANCE_WRITE)
  @ApiOperation({ summary: 'Um caixa com os lançamentos (o próprio, ou qualquer um com financeiro geral)' })
  session(@Param('id') id: string, @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<CashSessionDetail> {
    return this.finance.getSession(tenant.organizationId, user, id);
  }

  @Post('cash-sessions/:id/reopen')
  @RequirePermissions(PERMISSIONS.FINANCE_WRITE)
  @ApiOperation({ summary: 'Reabre um caixa fechado, com motivo' })
  reopen(@Param('id') id: string, @Body(new ZodValidationPipe(ReopenCashSessionSchema)) body: z.output<typeof ReopenCashSessionSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<CashSessionDetail> {
    return this.finance.reopen(tenant.organizationId, tenant.unitId, user, id, body.reason, metaOf(req));
  }

  // ---------------------------------------------------------------- relatório

  @Get('finance/report')
  @RequirePermissions(PERMISSIONS.FINANCE_READ)
  @ApiOperation({ summary: 'Relatório do mês: recebido, a receber, inadimplência, vendas, cancelamentos e caixas' })
  report(@Query(new ZodValidationPipe(MonthlyReportQuerySchema)) query: z.output<typeof MonthlyReportQuerySchema>,
    @CurrentTenant() tenant: TenantContext): Promise<MonthlyReport> {
    return this.finance.monthlyReport(tenant.organizationId, tenant.unitId, query.month);
  }
}
