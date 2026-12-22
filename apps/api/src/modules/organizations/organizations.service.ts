import { HttpStatus, Injectable } from '@nestjs/common';
import {
  maskPixKey,
  ModuleKey,
  ModuleKeySchema,
  Organization,
  OrganizationSchema,
  type PixSettings,
  type PixSettingsResponse,
  PixSettingsResponseSchema,
  UpdateOrganizationInput,
} from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { MutationMeta } from '../members/members.service';
import { BrandingService } from './branding.service';

@Injectable()
export class OrganizationsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly branding: BrandingService) {}

  async updateCurrentOrganization(organizationId: string, actorUserId: string,
    input: UpdateOrganizationInput): Promise<Organization> {
    const existing = await this.prisma.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { logoUrl: true, faviconUrl: true } });
    if (!existing) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Organização não encontrada.');
    const branding = input.branding;
    await this.prisma.organization.update({ where: { id: organizationId }, data: {
      ...('name' in input ? { name: input.name } : {}),
      ...('legalName' in input ? { legalName: input.legalName } : {}),
      ...('document' in input ? { document: input.document } : {}),
      ...('locale' in input ? { locale: input.locale } : {}),
      ...('timezone' in input ? { timezone: input.timezone } : {}),
      ...(branding ? {
        ...('brandName' in branding ? { brandName: branding.brandName } : {}),
        ...('logoUrl' in branding ? { logoUrl: branding.logoUrl } : {}),
        ...('faviconUrl' in branding ? { faviconUrl: branding.faviconUrl } : {}),
        ...('primaryColor' in branding ? { primaryColor: branding.primaryColor } : {}),
        ...('accentColor' in branding ? { accentColor: branding.accentColor } : {}),
        ...('logoDarkUrl' in branding ? { logoDarkUrl: branding.logoDarkUrl } : {}),
        ...('customDomain' in branding ? { customDomain: branding.customDomain } : {}),
        ...('portalTagline' in branding ? { portalTagline: branding.portalTagline } : {}),
        ...('supportEmail' in branding ? { supportEmail: branding.supportEmail } : {}),
        ...('supportPhone' in branding ? { supportPhone: branding.supportPhone } : {}),
      } : {}),
    } });
    for (const column of ['logoUrl', 'faviconUrl'] as const) {
      if (branding && column in branding && branding[column] !== existing[column]) await this.branding.removeFile(organizationId, existing[column]);
    }
    await this.audit.record({ organizationId, actorUserId, action: 'organization.updated',
      resourceType: 'organization', resourceId: organizationId,
      metadata: { fields: Object.keys(input), brandingFields: branding ? Object.keys(branding) : [] },
    });
    return this.getCurrentOrganization(organizationId);
  }

  async getPix(organizationId: string): Promise<PixSettingsResponse> {
    const org = await this.prisma.organization.findFirst({ where: { id: organizationId, deletedAt: null },
      select: { pixKeyType: true, pixKey: true, pixReceiverName: true, pixCity: true } });
    return PixSettingsResponseSchema.parse({ pix: org?.pixKey
      ? { keyType: org.pixKeyType, key: org.pixKey, receiverName: org.pixReceiverName, city: org.pixCity } : null });
  }

  /** Nulo tira a chave. O histórico guarda a troca com a chave mascarada (pode ser CPF ou celular). */
  async savePix(organizationId: string, actorUserId: string, pix: PixSettings | null, meta: MutationMeta): Promise<PixSettingsResponse> {
    const before = (await this.getPix(organizationId)).pix;
    await this.prisma.organization.update({ where: { id: organizationId }, data: {
      pixKeyType: pix?.keyType ?? null, pixKey: pix?.key ?? null, pixReceiverName: pix?.receiverName ?? null, pixCity: pix?.city ?? null } });
    await this.audit.record({ organizationId, actorUserId, action: 'organization.pix_updated', resourceType: 'organization', resourceId: organizationId,
      metadata: { from: before ? maskPixKey(before.key) : null, to: pix ? maskPixKey(pix.key) : null, receiverName: pix?.receiverName ?? null }, ...meta });
    return this.getPix(organizationId);
  }

  async getCurrentOrganization(organizationId: string): Promise<Organization> {
    const org = await this.prisma.organization.findFirst({
      where: {
        id: organizationId,
        deletedAt: null,
      },
      include: {
        modules: {
          where: { enabled: true },
          select: { moduleKey: true },
        },
      },
    });

    if (!org) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'Organização não encontrada.',
      );
    }

    const enabledModules = Array.from(
      new Set(
        org.modules
          .map((mod) => ModuleKeySchema.safeParse(mod.moduleKey))
          .filter((parsed): parsed is { success: true; data: ModuleKey } => parsed.success)
          .map((parsed) => parsed.data),
      ),
    );

    return OrganizationSchema.parse({
      id: org.id,
      name: org.name,
      slug: org.slug,
      legalName: org.legalName,
      document: org.document,
      locale: org.locale,
      timezone: org.timezone,
      currency: org.currency,
      status: org.status,
      branding: {
        brandName: org.brandName,
        logoUrl: org.logoUrl,
        faviconUrl: org.faviconUrl,
        primaryColor: org.primaryColor,
        accentColor: org.accentColor,
        logoDarkUrl: org.logoDarkUrl,
        customDomain: org.customDomain,
        portalTagline: org.portalTagline,
        supportEmail: org.supportEmail,
        supportPhone: org.supportPhone,
      },
      enabledModules,
      createdAt: org.createdAt.toISOString(),
      updatedAt: org.updatedAt.toISOString(),
    });
  }
}
