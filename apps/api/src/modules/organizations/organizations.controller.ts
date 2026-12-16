import { Body, Controller, Get, HttpStatus, Patch } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Organization, PERMISSIONS, TENANT_HEADERS, UpdateOrganizationInput, UpdateOrganizationSchema } from '@shapeiro/contracts';
import { z } from 'zod';
import { CurrentTenant } from '../../common/decorators/current-user.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ApiException } from '../../common/exceptions/api.exception';
import type { TenantContext } from '../../common/types/request-context';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { SafeAssetUrlSchema } from '../../common/utils/url';
import { OrganizationsService } from './organizations.service';

export const SafeBrandingSchema = UpdateOrganizationSchema.extend({
  branding: UpdateOrganizationSchema.shape.branding.unwrap().extend({
    logoUrl: SafeAssetUrlSchema.nullable().optional(),
    faviconUrl: SafeAssetUrlSchema.nullable().optional(),
    logoDarkUrl: SafeAssetUrlSchema.nullable().optional(),
  }).optional(),
});

@ApiTags('organization')
@ApiBearerAuth()
@Controller('organization')
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ORGANIZATION_READ)
  @ApiHeader({
    name: TENANT_HEADERS.UNIT_ID,
    required: false,
    description: 'Unidade ativa opcional validada contra a organização autenticada',
  })
  @ApiOperation({
    summary: 'Retorna os dados, branding white label e módulos ativos da organização autenticada',
  })
  @ApiOkResponse({ description: 'Contrato Organization de @shapeiro/contracts' })
  @ApiUnauthorizedResponse({ description: 'Não autenticado' })
  @ApiForbiddenResponse({ description: 'Sem permissão organization.read' })
  async getOrganization(
    @CurrentTenant() tenant: TenantContext | undefined,
  ): Promise<Organization> {
    if (!tenant) {
      throw new ApiException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Contexto de organização não encontrado.',
      );
    }

    return this.organizationsService.getCurrentOrganization(tenant.organizationId);
  }

  @Patch()
  @RequirePermissions(PERMISSIONS.ORGANIZATION_UPDATE)
  @ApiOperation({ summary: 'Atualiza nome e identidade white label da organização autenticada' })
  @ApiOkResponse({ description: 'Organization atualizado' })
  async updateOrganization(
    @Body(new ZodValidationPipe(SafeBrandingSchema)) body: UpdateOrganizationInput,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Organization> {
    return this.organizationsService.updateCurrentOrganization(tenant.organizationId, user.userId, body);
  }
}
