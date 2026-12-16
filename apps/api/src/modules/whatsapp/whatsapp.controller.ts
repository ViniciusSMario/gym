import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AutomationKeySchema, CreateLeadSchema, PERMISSIONS, SaveQuickReplySchema, SendWaMessageSchema, StartWaConversationSchema, UpdateAutomationSchema,
  UpdateLeadSchema, UpdateWaConversationSchema, WaConversationQuerySchema, WaThreadQuerySchema,
  type AutomationKey, type CreateLeadInput, type SaveQuickReplyInput, type SendWaMessageInput, type StartWaConversationInput, type UpdateAutomationInput,
  type UpdateLeadInput, type UpdateWaConversationInput, type WaConversationQuery, type WaThreadQuery,
} from '@shapeiro/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ApiException } from '../../common/exceptions/api.exception';
import { RequireModule } from '../../common/guards/module-enabled.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, RequestWithContext, TenantContext } from '../../common/types/request-context';
import { MediaUrlService } from '../storage/media-url.service';
import { AutomationsService } from './automations.service';
import { LeadsService, serializeLead } from './leads.service';
import { WhatsappService } from './whatsapp.service';

const KeyPipe = new ZodValidationPipe(AutomationKeySchema);
const UploadQuerySchema = z.object({ name: z.string().max(200).default('arquivo'), caption: z.string().max(1000).default('') });
const { CRM_READ, CRM_WRITE, ORGANIZATION_UPDATE, FINANCE_WRITE } = PERMISSIONS;

@ApiTags('whatsapp')
@ApiBearerAuth()
@Controller('whatsapp')
@RequireModule('crm')
// A conversa aberta atualiza a cada poucos segundos: o limite é por pessoa da equipe
@Throttle({ default: { limit: 300, ttl: 60_000 } })
export class WhatsappController {
  constructor(private readonly wa: WhatsappService, private readonly automations: AutomationsService) {}

  @Get('status') @RequirePermissions(CRM_READ)
  status(@CurrentTenant() t: TenantContext) { return this.wa.status(t.organizationId); }

  @Post('connect') @HttpCode(HttpStatus.OK) @RequirePermissions(CRM_READ, ORGANIZATION_UPDATE)
  @ApiOperation({ summary: 'Liga o número da academia (gera o QR Code)' })
  connect(@CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser) { return this.wa.connect(t.organizationId, u.userId); }

  @Post('disconnect') @HttpCode(HttpStatus.OK) @RequirePermissions(CRM_READ, ORGANIZATION_UPDATE)
  disconnect(@CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser) { return this.wa.disconnect(t.organizationId, u.userId); }

  @Get('unread') @RequirePermissions(CRM_READ)
  unread(@CurrentTenant() t: TenantContext) { return this.wa.unread(t.organizationId); }

  @Get('team') @RequirePermissions(CRM_READ)
  team(@CurrentTenant() t: TenantContext) { return this.wa.team(t.organizationId); }

  @Get('conversations') @RequirePermissions(CRM_READ)
  list(@Query(new ZodValidationPipe(WaConversationQuerySchema)) q: WaConversationQuery, @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser) {
    return this.wa.list(t.organizationId, u.userId, q);
  }

  @Post('conversations') @HttpCode(HttpStatus.OK) @RequirePermissions(CRM_WRITE)
  start(@Body(new ZodValidationPipe(StartWaConversationSchema)) body: StartWaConversationInput, @CurrentTenant() t: TenantContext) {
    return this.wa.start(t.organizationId, body);
  }

  @Get('conversations/:id') @RequirePermissions(CRM_READ)
  thread(@Param('id') id: string, @Query(new ZodValidationPipe(WaThreadQuerySchema)) q: WaThreadQuery, @CurrentTenant() t: TenantContext) {
    return this.wa.thread(t.organizationId, id, q);
  }

  @Get('conversations/:id/context') @RequirePermissions(CRM_READ)
  context(@Param('id') id: string, @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser) {
    return this.wa.context(t.organizationId, id, u.permissions.includes(FINANCE_WRITE));
  }

  @Patch('conversations/:id') @RequirePermissions(CRM_WRITE)
  update(@Param('id') id: string, @Body(new ZodValidationPipe(UpdateWaConversationSchema)) body: UpdateWaConversationInput, @CurrentTenant() t: TenantContext) {
    return this.wa.update(t.organizationId, id, body);
  }

  @Post('conversations/:id/read') @HttpCode(HttpStatus.NO_CONTENT) @RequirePermissions(CRM_WRITE)
  async read(@Param('id') id: string, @CurrentTenant() t: TenantContext): Promise<void> { await this.wa.markRead(t.organizationId, id); }

  @Post('conversations/:id/messages') @RequirePermissions(CRM_WRITE)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  send(@Param('id') id: string, @Body(new ZodValidationPipe(SendWaMessageSchema)) body: SendWaMessageInput, @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser) {
    return body.note ? this.wa.note(t.organizationId, u.userId, id, body.body) : this.wa.send(t.organizationId, id, body.body, { userId: u.userId });
  }

  @Post('conversations/:id/media') @RequirePermissions(CRM_WRITE)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @ApiOperation({ summary: 'Envia foto ou PDF (arquivo cru no corpo)' })
  media(@Param('id') id: string, @Query(new ZodValidationPipe(UploadQuerySchema)) q: { name: string; caption: string }, @Req() req: RequestWithContext,
    @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser) {
    return this.wa.sendUpload(t.organizationId, u.userId, id, req.body as Buffer, (req.headers['content-type'] ?? '').split(';')[0]!.trim(), q.name, q.caption);
  }

  // --- Respostas prontas
  @Get('quick-replies') @RequirePermissions(CRM_READ)
  quickReplies(@CurrentTenant() t: TenantContext) { return this.wa.quickReplies(t.organizationId); }
  @Post('quick-replies') @RequirePermissions(CRM_WRITE)
  createReply(@Body(new ZodValidationPipe(SaveQuickReplySchema)) body: SaveQuickReplyInput, @CurrentTenant() t: TenantContext) { return this.wa.saveQuickReply(t.organizationId, null, body); }
  @Put('quick-replies/:id') @RequirePermissions(CRM_WRITE)
  saveReply(@Param('id') id: string, @Body(new ZodValidationPipe(SaveQuickReplySchema)) body: SaveQuickReplyInput, @CurrentTenant() t: TenantContext) { return this.wa.saveQuickReply(t.organizationId, id, body); }
  @Delete('quick-replies/:id') @HttpCode(HttpStatus.NO_CONTENT) @RequirePermissions(CRM_WRITE)
  async removeReply(@Param('id') id: string, @CurrentTenant() t: TenantContext): Promise<void> { await this.wa.removeQuickReply(t.organizationId, id); }

  // --- Avisos automáticos (só o dono liga, desliga e muda o texto)
  @Get('automations') @RequirePermissions(CRM_READ)
  automationList(@CurrentTenant() t: TenantContext) { return this.automations.list(t.organizationId); }
  @Put('automations/:key') @RequirePermissions(CRM_READ, ORGANIZATION_UPDATE)
  automationUpdate(@Param('key', KeyPipe) key: AutomationKey, @Body(new ZodValidationPipe(UpdateAutomationSchema)) body: UpdateAutomationInput,
    @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser) { return this.automations.update(t.organizationId, u.userId, key, body); }
  @Post('automations/:key/preview') @HttpCode(HttpStatus.OK) @RequirePermissions(CRM_READ, ORGANIZATION_UPDATE)
  automationPreview(@Param('key', KeyPipe) key: AutomationKey, @Body(new ZodValidationPipe(UpdateAutomationSchema)) body: UpdateAutomationInput, @CurrentTenant() t: TenantContext) {
    return this.automations.preview(t.organizationId, key, body);
  }
}

@ApiTags('leads')
@ApiBearerAuth()
@Controller('leads')
@RequireModule('crm')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}
  @Get() @RequirePermissions(CRM_READ)
  board(@CurrentTenant() t: TenantContext) { return this.leads.board(t.organizationId); }
  @Get(':id') @RequirePermissions(CRM_READ)
  async get(@Param('id') id: string, @CurrentTenant() t: TenantContext) { return serializeLead(await this.leads.get(t.organizationId, id)); }
  @Post() @RequirePermissions(CRM_WRITE)
  create(@Body(new ZodValidationPipe(CreateLeadSchema)) body: CreateLeadInput, @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser) {
    return this.leads.create(t.organizationId, u.userId, body);
  }
  @Patch(':id') @RequirePermissions(CRM_WRITE)
  update(@Param('id') id: string, @Body(new ZodValidationPipe(UpdateLeadSchema)) body: UpdateLeadInput, @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser) {
    return this.leads.update(t.organizationId, u.userId, id, body);
  }
  @Delete(':id') @HttpCode(HttpStatus.NO_CONTENT) @RequirePermissions(CRM_WRITE)
  async remove(@Param('id') id: string, @CurrentTenant() t: TenantContext, @CurrentUser() u: AuthenticatedUser): Promise<void> { await this.leads.remove(t.organizationId, u.userId, id); }
}

const MediaQuerySchema = z.object({ exp: z.coerce.number().int(), sig: z.string().min(10).max(100) });

/** Arquivo da conversa por link assinado e curto: <img> e <audio> não mandam o token da sessão. */
@ApiTags('whatsapp')
@Controller('wa-media')
export class WaMediaController {
  constructor(private readonly wa: WhatsappService, private readonly urls: MediaUrlService) {}

  @Get(':id') @Public()
  async get(@Param('id') id: string, @Query() raw: unknown, @Res() res: Response): Promise<void> {
    const q = MediaQuerySchema.safeParse(raw);
    const media = q.success && this.urls.verify(id, q.data.exp, q.data.sig, undefined, 'wa-media') ? await this.wa.findMedia(id) : null;
    if (!media) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Arquivo não encontrado ou link expirado.');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox");
    await new Promise<void>((done, fail) => {
      res.sendFile(media.path, {
        headers: {
          'Content-Type': media.mime, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': `${media.mime === 'application/pdf' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(media.name ?? 'arquivo')}`,
        },
      }, (e) => (e && !res.headersSent ? fail(new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Arquivo não encontrado.')) : done()));
    });
  }
}
