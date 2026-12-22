import { Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Param, Patch, Post, Put, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { type BrandImageKind, BrandImageKindSchema, Organization, PERMISSIONS, type PixSettingsResponse, SavePixSettingsSchema, TENANT_HEADERS, UpdateOrganizationInput, UpdateOrganizationSchema } from '@shapeiro/contracts';
import { z } from 'zod';
import { CurrentTenant } from '../../common/decorators/current-user.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ApiException } from '../../common/exceptions/api.exception';
import type { TenantContext } from '../../common/types/request-context';
import type { AuthenticatedUser, RequestWithContext } from '../../common/types/request-context';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { metaOf } from '../members/members.controller';
import { SafeAssetUrlSchema } from '../../common/utils/url';
import { BrandingService } from './branding.service';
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
  constructor(private readonly organizationsService: OrganizationsService, private readonly branding: BrandingService) {}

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

  // A chave decide para onde vai o dinheiro dos alunos: ler e trocar é só de quem administra a academia.
  @Get('pix')
  @RequirePermissions(PERMISSIONS.ORGANIZATION_UPDATE)
  @ApiOperation({ summary: 'Chave Pix da academia (nulo = não cadastrada)' })
  getPix(@CurrentTenant() tenant: TenantContext): Promise<PixSettingsResponse> {
    return this.organizationsService.getPix(tenant.organizationId);
  }

  @Put('pix')
  @RequirePermissions(PERMISSIONS.ORGANIZATION_UPDATE)
  @ApiOperation({ summary: 'Cadastra ou troca a chave Pix que o aluno usa para pagar no app' })
  savePix(@Body(new ZodValidationPipe(SavePixSettingsSchema)) body: z.output<typeof SavePixSettingsSchema>, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<PixSettingsResponse> {
    return this.organizationsService.savePix(tenant.organizationId, user.userId, body, metaOf(req));
  }

  @Delete('pix')
  @RequirePermissions(PERMISSIONS.ORGANIZATION_UPDATE)
  @ApiOperation({ summary: 'Tira a chave: o app do aluno deixa de oferecer Pix' })
  removePix(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<PixSettingsResponse> {
    return this.organizationsService.savePix(tenant.organizationId, user.userId, null, metaOf(req));
  }

  @Post('brand-images/:kind')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.ORGANIZATION_UPDATE)
  @ApiOperation({ summary: 'Envia a logo ou o ícone (arquivo no corpo, Content-Type do arquivo)' })
  @ApiOkResponse({ description: 'Organization atualizado' })
  async uploadBrandImage(
    @Param('kind', new ZodValidationPipe(BrandImageKindSchema)) kind: BrandImageKind,
    @Headers('content-type') contentType: string | undefined,
    @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ): Promise<Organization> {
    await this.branding.setImage(tenant.organizationId, user.userId, kind, contentType, (req as { body?: unknown }).body);
    return this.organizationsService.getCurrentOrganization(tenant.organizationId);
  }
}
