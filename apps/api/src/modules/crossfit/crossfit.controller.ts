import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS, SaveWodResultSchema, SaveWodSchema, WodListQuerySchema,
  type MemberWodHistory, type WodDetail, type WodListResponse,
} from '@shapeiro/contracts';
import type { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { metaOf } from '../members/members.controller';
import { CrossfitService } from './crossfit.service';
import { RequireModule, RequireTrainingArea } from '../../common/guards/module-enabled.guard';

@ApiTags('crossfit')
@ApiBearerAuth()
@Controller('wods')
@RequireModule('crossfit')
@RequireTrainingArea('crossfit')
export class WodsController {
  constructor(private readonly crossfit: CrossfitService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.WORKOUTS_READ)
  @ApiOperation({ summary: 'WODs de um período (até 62 dias)' })
  list(@Query(new ZodValidationPipe(WodListQuerySchema)) query: z.output<typeof WodListQuerySchema>,
    @CurrentTenant() tenant: TenantContext): Promise<WodListResponse> {
    return this.crossfit.list(tenant.organizationId, query.from, query.to);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.WORKOUTS_READ)
  @ApiOperation({ summary: 'WOD com ranking, recordes e quadro do benchmark' })
  get(@Param('id') id: string, @CurrentTenant() tenant: TenantContext): Promise<WodDetail> {
    return this.crossfit.get(tenant.organizationId, id);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Cria WOD (For Time, AMRAP, EMOM, Tabata ou livre)' })
  create(@Body(new ZodValidationPipe(SaveWodSchema)) body: z.output<typeof SaveWodSchema>, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<WodDetail> {
    return this.crossfit.create(tenant.organizationId, user, body, metaOf(req));
  }

  @Put(':id')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Altera WOD (a pontuação não muda depois de haver resultado)' })
  save(@Param('id') id: string, @Body(new ZodValidationPipe(SaveWodSchema)) body: z.output<typeof SaveWodSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<WodDetail> {
    return this.crossfit.save(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Exclui WOD e seus resultados' })
  async remove(@Param('id') id: string, @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<void> {
    await this.crossfit.remove(tenant.organizationId, user, id, metaOf(req));
  }

  @Put(':id/results')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Lança ou corrige o resultado de um aluno (um por aluno)' })
  saveResult(@Param('id') id: string, @Body(new ZodValidationPipe(SaveWodResultSchema)) body: z.output<typeof SaveWodResultSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<WodDetail> {
    return this.crossfit.saveResult(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Delete(':id/results/:resultId')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Remove um resultado' })
  removeResult(@Param('id') id: string, @Param('resultId') resultId: string, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<WodDetail> {
    return this.crossfit.removeResult(tenant.organizationId, user, id, resultId, metaOf(req));
  }
}

@ApiTags('crossfit')
@ApiBearerAuth()
@Controller('members/:memberId/wod-results')
@RequireModule('crossfit')
@RequireTrainingArea('crossfit')
export class MemberWodResultsController {
  constructor(private readonly crossfit: CrossfitService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.WORKOUTS_READ)
  @ApiOperation({ summary: 'Benchmarks (melhor marca) e últimos resultados do aluno' })
  get(@Param('memberId') memberId: string, @CurrentTenant() tenant: TenantContext): Promise<MemberWodHistory> {
    return this.crossfit.memberHistory(tenant.organizationId, memberId);
  }
}
