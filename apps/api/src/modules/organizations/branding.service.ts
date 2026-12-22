import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BRAND_FILES_PATH, BRAND_IMAGE_MAX_BYTES, BRAND_IMAGE_TYPES, type BrandImageKind, type PublicBranding,
} from '@shapeiro/contracts';
import { randomUUID } from 'node:crypto';
import { ApiException } from '../../common/exceptions/api.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LocalStorageService } from '../storage/local-storage.service';
import { EXTENSION_BY_MIME, sniffMediaType } from '../storage/media-signature';

const FILE_NAME = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpg|webp)$/;
const MIME_BY_EXTENSION: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const COLUMN = { logo: 'logoUrl', icon: 'faviconUrl' } as const satisfies Record<BrandImageKind, string>;
const EMPTY: PublicBranding = { name: null, tagline: null, logoUrl: null, iconUrl: null, primaryColor: null };

@Injectable()
export class BrandingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: LocalStorageService,
  ) {}

  /** Academia única (ADR-007). Com mais de uma no banco não dá para saber qual mostrar: responde sem marca. */
  async current(): Promise<PublicBranding> {
    const orgs = await this.prisma.organization.findMany({
      where: { deletedAt: null }, take: 2,
      select: { name: true, brandName: true, portalTagline: true, logoUrl: true, faviconUrl: true, primaryColor: true },
    });
    const org = orgs[0];
    if (!org || orgs.length > 1) return EMPTY;
    return {
      name: org.brandName || org.name, tagline: org.portalTagline || null, logoUrl: org.logoUrl, iconUrl: org.faviconUrl,
      primaryColor: org.primaryColor,
    };
  }

  async setImage(organizationId: string, actorUserId: string, kind: BrandImageKind, declaredType: string | undefined, body: unknown): Promise<void> {
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Envie a imagem no corpo da requisição.');
    }
    const declared = (declaredType ?? '').split(';')[0]!.trim().toLowerCase();
    const sniffed = sniffMediaType(body);
    if (!sniffed || sniffed !== declared || !(BRAND_IMAGE_TYPES as readonly string[]).includes(sniffed)) {
      throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'VALIDATION_ERROR', 'Imagem não aceita. Use PNG, JPG ou WebP.',
        [{ field: 'file', code: 'invalid_type', message: 'O conteúdo do arquivo não corresponde a um formato aceito.' }]);
    }
    if (body.length > BRAND_IMAGE_MAX_BYTES) {
      throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, 'VALIDATION_ERROR', `Imagem grande demais (máximo ${BRAND_IMAGE_MAX_BYTES / 1024 / 1024} MB).`);
    }
    const column = COLUMN[kind];
    const before = await this.prisma.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { logoUrl: true, faviconUrl: true } });
    if (!before) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Organização não encontrada.');

    const name = `${randomUUID()}.${EXTENSION_BY_MIME[sniffed]}`;
    const key = this.keyOf(organizationId, name);
    await this.storage.put(key, body);
    try {
      await this.prisma.organization.update({ where: { id: organizationId }, data: { [column]: BRAND_FILES_PATH + name } });
    } catch (error) {
      await this.storage.remove(key);
      throw error;
    }
    await this.removeFile(organizationId, before[column]);
    await this.audit.record({ organizationId, actorUserId, action: 'organization.updated', resourceType: 'organization', resourceId: organizationId,
      metadata: { fields: ['branding'], brandingFields: [column], mimeType: sniffed, sizeBytes: body.length } });
  }

  /** Apaga do disco uma imagem que deixou de ser usada. Endereço externo ou caminho do site não é nosso: ignora. */
  async removeFile(organizationId: string, url: string | null): Promise<void> {
    if (!url?.startsWith(BRAND_FILES_PATH)) return;
    const name = url.slice(BRAND_FILES_PATH.length);
    if (FILE_NAME.test(name)) await this.storage.remove(this.keyOf(organizationId, name));
  }

  /** Só a imagem em uso é entregue: a que foi trocada ou removida deixa de existir. */
  async findFile(name: string): Promise<{ storageKey: string; mimeType: string } | null> {
    const extension = FILE_NAME.exec(name)?.[1];
    if (!extension) return null;
    const url = BRAND_FILES_PATH + name;
    const org = await this.prisma.organization.findFirst({
      where: { deletedAt: null, OR: [{ logoUrl: url }, { faviconUrl: url }] }, select: { id: true },
    });
    return org ? { storageKey: this.keyOf(org.id, name), mimeType: MIME_BY_EXTENSION[extension]! } : null;
  }

  private keyOf(organizationId: string, name: string): string {
    return `org/${organizationId}/brand/${name}`;
  }
}
