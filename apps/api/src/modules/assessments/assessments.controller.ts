import { Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AssessmentListQuerySchema, CreateAssessmentSchema, PERMISSIONS, PhotoPoseSchema, SaveAssessmentSchema,
  type Assessment, type AssessmentListResponse,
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
import { AssessmentsService } from './assessments.service';
import { RequireModule } from '../../common/guards/module-enabled.guard';

const PoseQuerySchema = z.object({ pose: PhotoPoseSchema }).strict();

@ApiTags('assessments')
@ApiBearerAuth()
@Controller('assessments')
@RequireModule('assessments')
export class AssessmentsController {
  constructor(private readonly assessments: AssessmentsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ASSESSMENTS_READ)
  @ApiOperation({ summary: 'Avaliações do aluno, da mais recente para a mais antiga' })
  list(@Query(new ZodValidationPipe(AssessmentListQuerySchema)) query: z.output<typeof AssessmentListQuerySchema>,
    @CurrentTenant() tenant: TenantContext): Promise<AssessmentListResponse> {
    return this.assessments.list(tenant.organizationId, query.memberId, query.limit);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.ASSESSMENTS_READ)
  @ApiOperation({ summary: 'Avaliação com anamnese, medidas, composição corporal e fotos' })
  get(@Param('id') id: string, @CurrentTenant() tenant: TenantContext): Promise<Assessment> {
    return this.assessments.get(tenant.organizationId, id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.ASSESSMENTS_WRITE)
  @ApiOperation({ summary: 'Registra uma avaliação física' })
  create(@Body(new ZodValidationPipe(CreateAssessmentSchema)) body: z.output<typeof CreateAssessmentSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Assessment> {
    return this.assessments.create(tenant.organizationId, user, body, metaOf(req));
  }

  @Put(':id')
  @RequirePermissions(PERMISSIONS.ASSESSMENTS_WRITE)
  @ApiOperation({ summary: 'Corrige uma avaliação (todos os campos)' })
  save(@Param('id') id: string, @Body(new ZodValidationPipe(SaveAssessmentSchema)) body: z.output<typeof SaveAssessmentSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Assessment> {
    return this.assessments.save(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.ASSESSMENTS_WRITE)
  @ApiOperation({ summary: 'Exclui a avaliação e as fotos de forma definitiva' })
  async remove(@Param('id') id: string, @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<void> {
    await this.assessments.remove(tenant.organizationId, user, id, metaOf(req));
  }

  @Post(':id/photos')
  @RequirePermissions(PERMISSIONS.ASSESSMENTS_WRITE)
  @ApiOperation({ summary: 'Envia a foto (frente, lado ou costas) crua no corpo; troca a anterior da mesma pose' })
  addPhoto(@Param('id') id: string, @Query(new ZodValidationPipe(PoseQuerySchema)) query: z.output<typeof PoseQuerySchema>,
    @Headers('content-type') contentType: string | undefined, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Assessment> {
    return this.assessments.addPhoto(tenant.organizationId, user, id, query.pose, contentType, req.body, metaOf(req));
  }

  @Delete(':id/photos/:photoId')
  @RequirePermissions(PERMISSIONS.ASSESSMENTS_WRITE)
  @ApiOperation({ summary: 'Apaga uma foto da avaliação' })
  removePhoto(@Param('id') id: string, @Param('photoId') photoId: string, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Assessment> {
    return this.assessments.removePhoto(tenant.organizationId, user, id, photoId, metaOf(req));
  }
}

const SignedQuerySchema = z.object({ exp: z.coerce.number().int(), sig: z.string().min(10).max(200) }).strict();

@ApiTags('assessments')
@Controller('assessment-photo')
export class AssessmentPhotoController {
  constructor(
    private readonly assessments: AssessmentsService,
    private readonly urls: MediaUrlService,
    private readonly storage: LocalStorageService,
  ) {}

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Entrega a foto da avaliação (URL assinada, vale 1 a 2 horas)' })
  async file(@Param('id') id: string, @Query() rawQuery: unknown, @Res() res: Response): Promise<void> {
    const query = SignedQuerySchema.safeParse(rawQuery);
    const photo = query.success && this.urls.verify(id, query.data.exp, query.data.sig, undefined, 'assessment-photo')
      ? await this.assessments.findPhoto(id) : null;
    if (!photo) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Foto não encontrada ou link expirado.');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'");
    res.setHeader('Referrer-Policy', 'no-referrer');
    await new Promise<void>((resolveSend, rejectSend) => {
      res.sendFile(this.storage.pathOf(photo.storageKey), {
        headers: { 'Content-Type': photo.mimeType, 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' },
        dotfiles: 'deny',
      }, (error) => (error && !res.headersSent ? rejectSend(new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Foto não encontrada.')) : resolveSend()));
    });
  }
}
