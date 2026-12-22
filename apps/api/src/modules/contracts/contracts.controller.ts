import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaperContractSchema, PERMISSIONS, SaveContractModelSchema, type ContractModelResponse, type MemberContract } from '@shapeiro/contracts';
import type { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { metaOf } from '../members/members.controller';
import { ContractsService } from './contracts.service';

@ApiTags('contracts')
@ApiBearerAuth()
@Controller()
export class ContractsController {
  constructor(private readonly contracts: ContractsService) {}

  @Get('contracts/model')
  @RequirePermissions(PERMISSIONS.CONTRACTS_READ)
  @ApiOperation({ summary: 'Texto do contrato, quantos assinaram e quem falta' })
  model(@CurrentTenant() tenant: TenantContext): Promise<ContractModelResponse> {
    return this.contracts.model(tenant.organizationId);
  }

  // O texto do contrato é decisão de quem administra; a recepção só consulta e registra assinatura.
  @Put('contracts/model')
  @RequirePermissions(PERMISSIONS.ORGANIZATION_UPDATE)
  @ApiOperation({ summary: 'Salva o texto do contrato como versão nova (contratos assinados não mudam)' })
  saveModel(@Body(new ZodValidationPipe(SaveContractModelSchema)) body: z.output<typeof SaveContractModelSchema>, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<ContractModelResponse> {
    return this.contracts.saveModel(tenant.organizationId, user, body, metaOf(req));
  }

  @Delete('contracts/model')
  @RequirePermissions(PERMISSIONS.ORGANIZATION_UPDATE)
  @ApiOperation({ summary: 'Para de usar o contrato (os assinados ficam guardados)' })
  removeModel(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<ContractModelResponse> {
    return this.contracts.removeModel(tenant.organizationId, user, metaOf(req));
  }

  @Get('members/:memberId/contract')
  @RequirePermissions(PERMISSIONS.CONTRACTS_READ)
  forMember(@CurrentTenant() tenant: TenantContext, @Param('memberId') memberId: string): Promise<MemberContract> {
    return this.contracts.forMember(tenant.organizationId, memberId);
  }

  @Post('members/:memberId/contract/paper')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.CONTRACTS_SIGN)
  @ApiOperation({ summary: 'Registra que o aluno assinou a via impressa' })
  paper(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Param('memberId') memberId: string, @Req() req: RequestWithContext,
    @Body(new ZodValidationPipe(PaperContractSchema)) body: z.output<typeof PaperContractSchema>): Promise<MemberContract> {
    return this.contracts.registerPaper(tenant.organizationId, user, memberId, body, metaOf(req));
  }

  @Delete('contracts/:id/paper')
  @RequirePermissions(PERMISSIONS.CONTRACTS_TERMINATE)
  @ApiOperation({ summary: 'Desfaz um "assinado no papel" marcado por engano' })
  undoPaper(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Req() req: RequestWithContext): Promise<MemberContract> {
    return this.contracts.undoPaper(tenant.organizationId, user, id, metaOf(req));
  }
}
