import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS, UpdateOrganizationModulesInput, UpdateOrganizationModulesSchema } from '@shapeiro/contracts';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, TenantContext } from '../../common/types/request-context';
import { ModulesService } from './modules.service';

@ApiTags('modules')
@ApiBearerAuth()
@Controller('modules')
export class ModulesController {
  constructor(private readonly service: ModulesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ORGANIZATION_READ)
  @ApiOperation({ summary: 'Lista módulos configurados na organização autenticada' })
  @ApiOkResponse({ description: 'OrganizationModulesResponse' })
  get(@CurrentTenant() tenant: TenantContext) {
    return this.service.list(tenant.organizationId);
  }

  @Patch()
  @RequirePermissions(PERMISSIONS.ORGANIZATION_MANAGE_MODULES)
  @ApiOperation({ summary: 'Ativa ou desativa módulos; core permanece obrigatório' })
  @ApiOkResponse({ description: 'OrganizationModulesResponse' })
  update(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(UpdateOrganizationModulesSchema)) body: UpdateOrganizationModulesInput) {
    return this.service.update(tenant.organizationId, user.userId, body);
  }
}
