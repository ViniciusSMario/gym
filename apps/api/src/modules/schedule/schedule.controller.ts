import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AgendaQuerySchema, AttendanceSchema, BookClassSchema, CreateClassScheduleSchema, OccurrenceOverrideSchema, OccurrenceQuerySchema,
  PERMISSIONS, PatchModalitySchema, SaveModalitySchema, UpdateClassScheduleSchema,
  type AgendaInstructor, type AgendaModality, type AgendaResponse, type ClassSchedule, type OccurrenceDetail,
} from '@shapeiro/contracts';
import type { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { metaOf } from '../members/members.controller';
import { ScheduleService } from './schedule.service';
import { RequireModule } from '../../common/guards/module-enabled.guard';

@ApiTags('agenda')
@ApiBearerAuth()
@Controller()
export class ScheduleController {
  constructor(private readonly schedule: ScheduleService) {}

  // --- Modalidades ---------------------------------------------------------------------------
  @Get('modalities')
  @RequirePermissions(PERMISSIONS.SCHEDULE_READ)
  @ApiOperation({ summary: 'Modalidades da academia (musculação, CrossFit, pilates...)' })
  modalities(@CurrentTenant() t: TenantContext): Promise<AgendaModality[]> {
    return this.schedule.listModalities(t.organizationId);
  }

  @Post('modalities')
  @RequirePermissions(PERMISSIONS.MODALITIES_WRITE)
  @ApiOperation({ summary: 'Cria uma modalidade' })
  createModality(@Body(new ZodValidationPipe(SaveModalitySchema)) body: z.output<typeof SaveModalitySchema>, @CurrentTenant() t: TenantContext,
    @CurrentUser() u: AuthenticatedUser, @Req() req: RequestWithContext): Promise<AgendaModality> {
    return this.schedule.createModality(t.organizationId, u, body, metaOf(req));
  }

  @Patch('modalities/:id')
  @RequirePermissions(PERMISSIONS.MODALITIES_WRITE)
  @ApiOperation({ summary: 'Edita ou desativa uma modalidade' })
  updateModality(@Param('id') id: string, @Body(new ZodValidationPipe(PatchModalitySchema)) body: z.output<typeof PatchModalitySchema>,
    @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser, @Req() req: RequestWithContext): Promise<AgendaModality> {
    return this.schedule.updateModality(t.organizationId, u, id, body, metaOf(req));
  }

  // --- Equipe e grade ------------------------------------------------------------------------
  @RequireModule('schedule')
  @Get('agenda/instructors')
  @RequirePermissions(PERMISSIONS.SCHEDULE_READ)
  @ApiOperation({ summary: 'Quem dá aula: equipe ativa com especialidade' })
  instructors(@CurrentTenant() t: TenantContext): Promise<AgendaInstructor[]> {
    return this.schedule.instructors(t.organizationId);
  }

  @RequireModule('schedule')
  @Get('class-schedules')
  @RequirePermissions(PERMISSIONS.SCHEDULE_READ)
  @ApiOperation({ summary: 'Grade semanal de aulas' })
  schedules(@CurrentTenant() t: TenantContext): Promise<ClassSchedule[]> {
    return this.schedule.listSchedules(t.organizationId);
  }

  @RequireModule('schedule')
  @Post('class-schedules')
  @RequirePermissions(PERMISSIONS.MODALITIES_WRITE)
  @ApiOperation({ summary: 'Põe aula na grade (uma por dia da semana escolhido)' })
  createSchedules(@Body(new ZodValidationPipe(CreateClassScheduleSchema)) body: z.output<typeof CreateClassScheduleSchema>, @CurrentTenant() t: TenantContext,
    @CurrentUser() u: AuthenticatedUser, @Req() req: RequestWithContext): Promise<ClassSchedule[]> {
    return this.schedule.createSchedules(t.organizationId, u, body, metaOf(req));
  }

  @RequireModule('schedule')
  @Patch('class-schedules/:id')
  @RequirePermissions(PERMISSIONS.MODALITIES_WRITE)
  @ApiOperation({ summary: 'Edita uma aula da grade' })
  updateSchedule(@Param('id') id: string, @Body(new ZodValidationPipe(UpdateClassScheduleSchema)) body: z.output<typeof UpdateClassScheduleSchema>,
    @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser, @Req() req: RequestWithContext): Promise<ClassSchedule> {
    return this.schedule.updateSchedule(t.organizationId, u, id, body, metaOf(req));
  }

  @RequireModule('schedule')
  @Delete('class-schedules/:id')
  @RequirePermissions(PERMISSIONS.MODALITIES_WRITE)
  @ApiOperation({ summary: 'Tira a aula da grade (cancela as reservas futuras)' })
  removeSchedule(@Param('id') id: string, @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser,
    @Req() req: RequestWithContext): Promise<{ canceledBookings: number }> {
    return this.schedule.removeSchedule(t.organizationId, u, id, metaOf(req));
  }

  // --- Calendário ----------------------------------------------------------------------------
  @RequireModule('schedule')
  @Get('agenda')
  @RequirePermissions(PERMISSIONS.SCHEDULE_READ)
  @ApiOperation({ summary: 'Aulas do período, com vagas ocupadas, substitutos e cancelamentos' })
  agenda(@Query(new ZodValidationPipe(AgendaQuerySchema)) q: z.output<typeof AgendaQuerySchema>, @CurrentTenant() t: TenantContext): Promise<AgendaResponse> {
    return this.schedule.agenda(t.organizationId, q.from, q.to);
  }

  @RequireModule('schedule')
  @Get('agenda/occurrence')
  @RequirePermissions(PERMISSIONS.SCHEDULE_READ)
  @ApiOperation({ summary: 'Uma aula num dia, com a lista de alunos' })
  occurrence(@Query(new ZodValidationPipe(OccurrenceQuerySchema)) q: z.output<typeof OccurrenceQuerySchema>, @CurrentTenant() t: TenantContext): Promise<OccurrenceDetail> {
    return this.schedule.occurrence(t.organizationId, q.scheduleId, q.date);
  }

  @RequireModule('schedule')
  @Put('class-occurrences')
  @RequirePermissions(PERMISSIONS.MODALITIES_WRITE)
  @ApiOperation({ summary: 'Cancela a aula de um dia ou põe um professor substituto' })
  override(@Body(new ZodValidationPipe(OccurrenceOverrideSchema)) body: z.output<typeof OccurrenceOverrideSchema>, @CurrentTenant() t: TenantContext,
    @CurrentUser() u: AuthenticatedUser, @Req() req: RequestWithContext): Promise<OccurrenceDetail> {
    return this.schedule.overrideOccurrence(t.organizationId, u, body, metaOf(req));
  }

  // --- Reservas ------------------------------------------------------------------------------
  @RequireModule('schedule')
  @Post('class-bookings')
  @RequirePermissions(PERMISSIONS.SCHEDULE_WRITE)
  @ApiOperation({ summary: 'Reserva a vaga de um aluno numa aula' })
  book(@Body(new ZodValidationPipe(BookClassSchema)) body: z.output<typeof BookClassSchema>, @CurrentTenant() t: TenantContext,
    @CurrentUser() u: AuthenticatedUser, @Req() req: RequestWithContext): Promise<OccurrenceDetail> {
    return this.schedule.book(t.organizationId, u, body, metaOf(req));
  }

  @RequireModule('schedule')
  @Post('class-bookings/:id/cancel')
  @RequirePermissions(PERMISSIONS.SCHEDULE_WRITE)
  @ApiOperation({ summary: 'Cancela a reserva (até a aula começar)' })
  cancel(@Param('id') id: string, @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser, @Req() req: RequestWithContext): Promise<OccurrenceDetail> {
    return this.schedule.cancelBooking(t.organizationId, u, id, metaOf(req));
  }

  @RequireModule('schedule')
  @Post('class-bookings/:id/attendance')
  @RequirePermissions(PERMISSIONS.SCHEDULE_READ)
  @ApiOperation({ summary: 'Presença ou falta (professor da aula ou quem gerencia a agenda)' })
  attendance(@Param('id') id: string, @Body(new ZodValidationPipe(AttendanceSchema)) body: z.output<typeof AttendanceSchema>,
    @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser, @Req() req: RequestWithContext): Promise<OccurrenceDetail> {
    return this.schedule.attendance(t.organizationId, u, id, body.status, u.permissions.includes(PERMISSIONS.SCHEDULE_WRITE), metaOf(req));
  }
}
