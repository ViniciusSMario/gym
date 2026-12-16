import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CreateGoalSchema, PERMISSIONS, ProgressQuerySchema, SaveTrainingProfileSchema, UpdateGoalSchema,
  type Goal, type MemberProgress, type TrainingProfile,
} from '@shapeiro/contracts';
import type { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { metaOf } from '../members/members.controller';
import { ProgressService } from './progress.service';

@ApiTags('progress')
@ApiBearerAuth()
@Controller('members/:memberId')
export class MemberProgressController {
  constructor(private readonly progress: ProgressService) {}

  @Get('progress')
  @RequirePermissions(PERMISSIONS.WORKOUTS_READ)
  @ApiOperation({ summary: 'Evolução do aluno: objetivo, frequência, recordes, cargas e metas' })
  get(@Param('memberId') memberId: string, @Query(new ZodValidationPipe(ProgressQuerySchema)) query: z.output<typeof ProgressQuerySchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<MemberProgress> {
    return this.progress.progress(tenant.organizationId, user.permissions.includes(PERMISSIONS.ASSESSMENTS_READ), memberId, query.weeks);
  }

  @Put('training-profile')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Objetivo de treino e meta de treinos por semana' })
  saveProfile(@Param('memberId') memberId: string, @Body(new ZodValidationPipe(SaveTrainingProfileSchema)) body: z.output<typeof SaveTrainingProfileSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<TrainingProfile> {
    return this.progress.saveProfile(tenant.organizationId, user, memberId, body, metaOf(req));
  }
}

@ApiTags('progress')
@ApiBearerAuth()
@Controller('member-goals')
export class MemberGoalsController {
  constructor(private readonly progress: ProgressService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Cria meta (peso, gordura, perímetro, carga ou livre) com prazo' })
  create(@Body(new ZodValidationPipe(CreateGoalSchema)) body: z.output<typeof CreateGoalSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Goal> {
    return this.progress.createGoal(tenant.organizationId, user, body, metaOf(req));
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Altera meta: valor, prazo, observação ou situação (concluída/cancelada/ativa)' })
  update(@Param('id') id: string, @Body(new ZodValidationPipe(UpdateGoalSchema)) body: z.output<typeof UpdateGoalSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Goal> {
    return this.progress.updateGoal(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Exclui a meta' })
  async remove(@Param('id') id: string, @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<void> {
    await this.progress.deleteGoal(tenant.organizationId, user, id, metaOf(req));
  }
}
