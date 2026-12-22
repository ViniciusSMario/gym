import { Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS, ReviewCertificateSchema, TeamCertificateUploadSchema, type MemberCertificates, type PendingCertificates, type ReviewCertificateInput,
} from '@shapeiro/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ApiException } from '../../common/exceptions/api.exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { metaOf } from '../members/members.controller';
import { LocalStorageService } from '../storage/local-storage.service';
import { MediaUrlService } from '../storage/media-url.service';
import { CertificatesService } from './certificates.service';

@ApiTags('certificates')
@ApiBearerAuth()
@Controller()
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @Get('certificates/pending')
  @RequirePermissions(PERMISSIONS.DOCUMENTS_APPROVE)
  @ApiOperation({ summary: 'Atestados enviados pelos alunos, esperando conferência' })
  pending(@CurrentTenant() tenant: TenantContext): Promise<PendingCertificates> {
    return this.certificates.pending(tenant.organizationId);
  }

  @Post('certificates/:id/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.DOCUMENTS_APPROVE)
  @ApiOperation({ summary: 'Aprova com validade ou recusa com o motivo (o aluno vê no app)' })
  review(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Req() req: RequestWithContext,
    @Body(new ZodValidationPipe(ReviewCertificateSchema)) body: ReviewCertificateInput): Promise<MemberCertificates> {
    return this.certificates.review(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Delete('certificates/:id')
  @RequirePermissions(PERMISSIONS.DOCUMENTS_APPROVE)
  @ApiOperation({ summary: 'Apaga o atestado e o arquivo' })
  remove(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Req() req: RequestWithContext): Promise<MemberCertificates> {
    return this.certificates.remove(tenant.organizationId, user, id, metaOf(req));
  }

  @Get('members/:memberId/certificates')
  @RequirePermissions(PERMISSIONS.DOCUMENTS_READ)
  forMember(@CurrentTenant() tenant: TenantContext, @Param('memberId') memberId: string): Promise<MemberCertificates> {
    return this.certificates.forMember(tenant.organizationId, memberId);
  }

  @Post('members/:memberId/certificates')
  @RequirePermissions(PERMISSIONS.DOCUMENTS_WRITE)
  @ApiOperation({ summary: 'Guarda o atestado entregue na recepção (foto ou PDF cru no corpo)' })
  send(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Param('memberId') memberId: string, @Req() req: RequestWithContext,
    @Query(new ZodValidationPipe(TeamCertificateUploadSchema)) query: z.output<typeof TeamCertificateUploadSchema>,
    @Headers('content-type') type: string | undefined): Promise<MemberCertificates> {
    return this.certificates.sendFromTeam(tenant.organizationId, user, memberId, query, type, req.body, metaOf(req));
  }
}

const SignedQuerySchema = z.object({ exp: z.coerce.number().int(), sig: z.string().min(10).max(200) }).strict();

/** Arquivo por link assinado e curto: <img> não manda o token da sessão. */
@ApiTags('certificates')
@Controller('member-document')
export class MemberDocumentFileController {
  constructor(private readonly certificates: CertificatesService, private readonly urls: MediaUrlService, private readonly storage: LocalStorageService) {}

  @Public()
  @Get(':id')
  async file(@Param('id') id: string, @Query() raw: unknown, @Res() res: Response): Promise<void> {
    const q = SignedQuerySchema.safeParse(raw);
    const file = q.success && this.urls.verify(id, q.data.exp, q.data.sig, undefined, 'member-document') ? await this.certificates.findFile(id) : null;
    if (!file) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Arquivo não encontrado ou link expirado.');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; sandbox");
    res.setHeader('Referrer-Policy', 'no-referrer');
    await new Promise<void>((done, fail) => {
      res.sendFile(this.storage.pathOf(file.storageKey), {
        headers: {
          'Content-Type': file.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': `${file.mimeType === 'application/pdf' ? 'attachment' : 'inline'}; filename="${file.fileName}"`,
        }, dotfiles: 'deny',
      }, (error) => (error && !res.headersSent ? fail(new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Arquivo não encontrado.')) : done()));
    });
  }
}
