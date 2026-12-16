import { Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CreateExerciseSchema, ExerciseListQuerySchema, PERMISSIONS, UpdateExerciseSchema, type CreateExerciseInput, type Exercise,
  type ExerciseListResponse, type UpdateExerciseInput,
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
import { ExercisesService } from './exercises.service';
import { RequireModule, RequireTrainingArea } from '../../common/guards/module-enabled.guard';

type ListQuery = z.output<typeof ExerciseListQuerySchema>;

@ApiTags('exercises')
@ApiBearerAuth()
@Controller('exercises')
@RequireModule('workouts')
@RequireTrainingArea('workouts')
export class ExercisesController {
  constructor(private readonly exercises: ExercisesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.WORKOUTS_READ)
  @ApiOperation({ summary: 'Biblioteca: catálogo + exercícios da academia, com busca e filtros' })
  list(@Query(new ZodValidationPipe(ExerciseListQuerySchema)) query: ListQuery, @CurrentTenant() tenant: TenantContext): Promise<ExerciseListResponse> {
    return this.exercises.list(tenant.organizationId, query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.WORKOUTS_READ)
  @ApiOperation({ summary: 'Detalhe do exercício com mídias e créditos' })
  get(@Param('id') id: string, @CurrentTenant() tenant: TenantContext): Promise<Exercise> {
    return this.exercises.get(tenant.organizationId, id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Cadastra exercício próprio da academia' })
  create(@Body(new ZodValidationPipe(CreateExerciseSchema)) body: CreateExerciseInput, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Exercise> {
    return this.exercises.create(tenant.organizationId, user, body, metaOf(req));
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Altera exercício próprio (o do catálogo é só leitura)' })
  update(@Param('id') id: string, @Body(new ZodValidationPipe(UpdateExerciseSchema)) body: UpdateExerciseInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Exercise> {
    return this.exercises.update(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Remove exercício próprio (lógico)' })
  async remove(@Param('id') id: string, @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<void> {
    await this.exercises.remove(tenant.organizationId, user, id, metaOf(req));
  }

  @Post(':id/media')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Envia imagem, GIF ou vídeo (arquivo no corpo, Content-Type do arquivo)' })
  addMedia(@Param('id') id: string, @Headers('content-type') contentType: string | undefined, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Exercise> {
    return this.exercises.addMedia(tenant.organizationId, user, id, contentType, (req as { body?: unknown }).body, metaOf(req));
  }

  @Delete(':id/media/:mediaId')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Remove um arquivo do exercício' })
  removeMedia(@Param('id') id: string, @Param('mediaId') mediaId: string, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Exercise> {
    return this.exercises.removeMedia(tenant.organizationId, user, id, mediaId, metaOf(req));
  }
}

const MediaQuerySchema = z.object({ exp: z.coerce.number().int(), sig: z.string().min(10).max(200) }).strict();

/** Arquivo enviado pela academia, aberto por URL assinada (img/video não mandam o token de acesso). */
@ApiTags('exercises')
@Controller('exercise-media')
export class ExerciseMediaController {
  constructor(
    private readonly exercises: ExercisesService,
    private readonly urls: MediaUrlService,
    private readonly storage: LocalStorageService,
  ) {}

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Entrega o arquivo de um exercício da academia (URL assinada e temporária)' })
  async file(@Param('id') id: string, @Query() rawQuery: unknown, @Res() res: Response): Promise<void> {
    const query = MediaQuerySchema.safeParse(rawQuery);
    const media = query.success && this.urls.verify(id, query.data.exp, query.data.sig) ? await this.exercises.findUploadedMedia(id) : null;
    if (!media) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Arquivo não encontrado ou link expirado.');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'");
    await new Promise<void>((resolveSend, rejectSend) => {
      res.sendFile(this.storage.pathOf(media.storageKey), {
        headers: { 'Content-Type': media.mimeType, 'Cache-Control': 'private, max-age=3600', 'Content-Disposition': 'inline' },
        dotfiles: 'deny',
      }, (error) => (error && !res.headersSent ? rejectSend(new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Arquivo não encontrado.')) : resolveSend()));
    });
  }
}
