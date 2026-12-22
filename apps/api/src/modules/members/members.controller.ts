import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CreateMemberSchema, MemberDuplicateCheckSchema, MemberImportRequestSchema, MemberListQuerySchema, PERMISSIONS, SetMemberBlockSchema,
  UpdateMemberSchema, type CreateMemberInput, type Member, type MemberDetail, type MemberDuplicateCheckInput,
  type MemberDuplicateResponse, type MemberImportPreview, type MemberImportResult, type MemberListResponse, type UpdateMemberInput,
} from '@shapeiro/contracts';
import type { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { MemberImportService } from './member-import.service';
import { MembersService } from './members.service';

export const metaOf = (req: RequestWithContext) => ({
  requestId: req.requestId, ipAddress: req.ip, userAgent: req.headers['user-agent'],
});

@ApiTags('members')
@ApiBearerAuth()
@Controller('members')
export class MembersController {
  constructor(private readonly members: MembersService, private readonly imports: MemberImportService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.MEMBERS_READ)
  @ApiOperation({ summary: 'Lista alunos com status calculado (§3)' })
  list(@Query(new ZodValidationPipe(MemberListQuerySchema)) query: z.infer<typeof MemberListQuerySchema>,
    @CurrentTenant() tenant: TenantContext): Promise<MemberListResponse> {
    return this.members.list(tenant.organizationId, query);
  }

  @Post('duplicates')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.MEMBERS_READ)
  @ApiOperation({ summary: 'Possíveis duplicados por CPF, telefone e e-mail (§13)' })
  duplicates(@Body(new ZodValidationPipe(MemberDuplicateCheckSchema)) body: MemberDuplicateCheckInput,
    @CurrentTenant() tenant: TenantContext): Promise<MemberDuplicateResponse> {
    return this.members.findDuplicates(tenant.organizationId, body);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.MEMBERS_WRITE)
  @ApiOperation({ summary: 'Cadastra aluno (nasce Sem plano)' })
  create(@Body(new ZodValidationPipe(CreateMemberSchema)) body: CreateMemberInput, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Member> {
    return this.members.create(tenant.organizationId, user, body, metaOf(req));
  }

  /** Importar cria planos com o valor da planilha, sem passar pelo limite de desconto: só quem aprova desconto. */
  @Post('import/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.MEMBERS_WRITE, PERMISSIONS.SUBSCRIPTIONS_WRITE, PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE)
  @ApiOperation({ summary: 'Confere a planilha de alunos sem gravar nada' })
  previewImport(@Body(new ZodValidationPipe(MemberImportRequestSchema)) body: z.output<typeof MemberImportRequestSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<MemberImportPreview> {
    return this.imports.preview(tenant.organizationId, tenant.unitId, user, body);
  }

  @Post('import')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.MEMBERS_WRITE, PERMISSIONS.SUBSCRIPTIONS_WRITE, PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE)
  @ApiOperation({ summary: 'Importa os alunos da planilha, com plano e vencimento' })
  import(@Body(new ZodValidationPipe(MemberImportRequestSchema)) body: z.output<typeof MemberImportRequestSchema>, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<MemberImportResult> {
    return this.imports.run(tenant.organizationId, tenant.unitId, user, body, metaOf(req));
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.MEMBERS_READ)
  @ApiOperation({ summary: 'Ficha do aluno: dados, status calculado, assinaturas, titular e dependentes' })
  detail(@Param('id') id: string, @CurrentTenant() tenant: TenantContext): Promise<MemberDetail> {
    return this.members.detail(tenant.organizationId, id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.MEMBERS_WRITE)
  @ApiOperation({ summary: 'Atualiza cadastro do aluno' })
  update(@Param('id') id: string, @Body(new ZodValidationPipe(UpdateMemberSchema)) body: UpdateMemberInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Member> {
    return this.members.update(tenant.organizationId, user, id, body, metaOf(req));
  }

  @Post(':id/block')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.MEMBERS_WRITE)
  @ApiOperation({ summary: 'Bloqueia ou desbloqueia o aluno, com motivo' })
  block(@Param('id') id: string, @Body(new ZodValidationPipe(SetMemberBlockSchema)) body: z.infer<typeof SetMemberBlockSchema>,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithContext): Promise<Member> {
    return this.members.setBlock(tenant.organizationId, user, id, body.blocked, body.reason, metaOf(req));
  }
}
