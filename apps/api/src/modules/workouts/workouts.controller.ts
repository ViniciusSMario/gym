import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CreateWorkoutPlanSchema, LogWorkoutSessionSchema, PERMISSIONS, PrescribeWorkoutSchema, SaveAsTemplateSchema,
  SaveWorkoutPlanSchema, UpdateWorkoutPlanStatusSchema, WorkoutPlanListQuerySchema, WorkoutSessionListQuerySchema,
  type PrescribeWorkoutInput, type SaveAsTemplateInput, type WorkoutPlan, type WorkoutPlanListResponse, type WorkoutSession,
  type WorkoutSessionListResponse,
} from '@shapeiro/contracts';
import type { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { metaOf } from '../members/members.controller';
import { WorkoutsService } from './workouts.service';
import { RequireModule, RequireTrainingArea } from '../../common/guards/module-enabled.guard';

@ApiTags('workouts')
@ApiBearerAuth()
@Controller('workout-plans')
@RequireModule('workouts')
@RequireTrainingArea('workouts')
export class WorkoutPlansController {
  constructor(private readonly workouts: WorkoutsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.WORKOUTS_READ)
  @ApiOperation({ summary: 'Lista modelos (scope=templates) ou fichas dos alunos (scope=members)' })
  list(@Query(new ZodValidationPipe(WorkoutPlanListQuerySchema)) query: z.output<typeof WorkoutPlanListQuerySchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<WorkoutPlanListResponse> {
    return this.workouts.list(tenant.organizationId, query, user);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.WORKOUTS_READ)
  @ApiOperation({ summary: 'Ficha completa com dias e exercícios' })
  get(@Param('id') id: string, @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<WorkoutPlan> {
    return this.workouts.get(tenant.organizationId, id, user);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Cria ficha (com memberId) ou modelo (sem memberId)' })
  create(@Body(new ZodValidationPipe(CreateWorkoutPlanSchema)) body: z.output<typeof CreateWorkoutPlanSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<WorkoutPlan> {
    return this.workouts.create(tenant.organizationId, user, body, metaOf(req));
  }

  @Put(':id')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Salva a ficha inteira (dias e exercícios são substituídos)' })
  save(@Param('id') id: string, @Body(new ZodValidationPipe(SaveWorkoutPlanSchema)) body: z.output<typeof SaveWorkoutPlanSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<WorkoutPlan> {
    return this.workouts.save(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Post(':id/prescribe')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Copia a ficha para o aluno; a ficha ativa anterior dele é arquivada' })
  prescribe(@Param('id') id: string, @Body(new ZodValidationPipe(PrescribeWorkoutSchema)) body: PrescribeWorkoutInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<WorkoutPlan> {
    return this.workouts.prescribe(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Post(':id/save-as-template')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Copia a ficha como modelo reutilizável' })
  saveAsTemplate(@Param('id') id: string, @Body(new ZodValidationPipe(SaveAsTemplateSchema)) body: SaveAsTemplateInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<WorkoutPlan> {
    return this.workouts.saveAsTemplate(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Patch(':id/status')
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Ativa ou arquiva; ativar a ficha de um aluno arquiva a anterior' })
  setStatus(@Param('id') id: string, @Body(new ZodValidationPipe(UpdateWorkoutPlanStatusSchema)) body: z.output<typeof UpdateWorkoutPlanStatusSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<WorkoutPlan> {
    return this.workouts.setStatus(tenant.organizationId, user, id, body.status, metaOf(req));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Exclui a ficha (lógico); treinos registrados continuam no histórico' })
  async remove(@Param('id') id: string, @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<void> {
    await this.workouts.remove(tenant.organizationId, user, id, metaOf(req));
  }
}

@ApiTags('workouts')
@ApiBearerAuth()
@Controller('workout-sessions')
@RequireModule('workouts')
@RequireTrainingArea('workouts')
export class WorkoutSessionsController {
  constructor(private readonly workouts: WorkoutsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.WORKOUTS_READ)
  @ApiOperation({ summary: 'Treinos feitos pelo aluno, do mais recente para o mais antigo' })
  list(@Query(new ZodValidationPipe(WorkoutSessionListQuerySchema)) query: z.output<typeof WorkoutSessionListQuerySchema>,
    @CurrentTenant() tenant: TenantContext): Promise<WorkoutSessionListResponse> {
    return this.workouts.listSessions(tenant.organizationId, query.memberId, query.limit);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Registra o treino feito: carga e repetições reais por série' })
  log(@Body(new ZodValidationPipe(LogWorkoutSessionSchema)) body: z.output<typeof LogWorkoutSessionSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<WorkoutSession> {
    return this.workouts.logSession(tenant.organizationId, user, body, metaOf(req));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.WORKOUTS_WRITE)
  @ApiOperation({ summary: 'Apaga um registro de treino lançado por engano' })
  async remove(@Param('id') id: string, @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<void> {
    await this.workouts.removeSession(tenant.organizationId, user, id, metaOf(req));
  }
}
