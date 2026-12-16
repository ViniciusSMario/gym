import { Body, Controller, Get, HttpStatus, Param, Patch, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  PERMISSIONS,
  TENANT_HEADERS,
  Unit,
  UpdateUnitInput,
  UpdateUnitSchema,
} from '@shapeiro/contracts';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ApiException } from '../../common/exceptions/api.exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type {
  AuthenticatedUser,
  RequestWithContext,
  TenantContext,
} from '../../common/types/request-context';
import { UnitsListResponse, UnitsService } from './units.service';

@ApiTags('units')
@ApiBearerAuth()
@Controller('units')
export class UnitsController {
  constructor(private readonly unitsService: UnitsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.UNITS_READ)
  @ApiHeader({
    name: TENANT_HEADERS.UNIT_ID,
    required: false,
    description: 'Unidade ativa opcional validada contra a organização autenticada',
  })
  @ApiOperation({
    summary: 'Lista as unidades da organização autenticada acessíveis ao usuário',
  })
  @ApiOkResponse({
    description: 'Lista de unidades (Unit[]) e indicador singleUnitMode',
  })
  @ApiUnauthorizedResponse({ description: 'Não autenticado' })
  @ApiForbiddenResponse({ description: 'Sem permissão units.read' })
  async listUnits(
    @CurrentTenant() tenant: TenantContext | undefined,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ): Promise<UnitsListResponse> {
    if (!tenant || !user) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Sessão autenticada não encontrada.',
      );
    }

    return this.unitsService.listUnits(tenant.organizationId, user);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.UNITS_READ)
  @ApiOperation({ summary: 'Consulta unidade acessível da organização autenticada' })
  @ApiOkResponse({ description: 'Unit' })
  async getUnit(@Param('id') id: string, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser): Promise<Unit> {
    return this.unitsService.getUnit(tenant.organizationId, user, id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.UNITS_UPDATE)
  @ApiOperation({ summary: 'Atualiza unidade da organização autenticada' })
  @ApiOkResponse({ description: 'Unit atualizado' })
  async updateUnit(@Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateUnitSchema)) body: UpdateUnitInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<Unit> {
    return this.unitsService.updateUnit(tenant.organizationId, user, id, body, {
      requestId: req.requestId, ipAddress: req.ip, userAgent: req.headers['user-agent'],
    });
  }
}
