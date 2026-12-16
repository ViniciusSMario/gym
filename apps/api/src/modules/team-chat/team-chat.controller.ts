import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  SendTeamMessageSchema, TeamChatListQuerySchema,
  type SendTeamMessageInput, type TeamChatListQuery, type TeamChatPage, type TeamChatUnread, type TeamMessage,
} from '@shapeiro/contracts';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { AllowAuthenticated } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, TenantContext } from '../../common/types/request-context';
import { TeamChatService } from './team-chat.service';

/** Qualquer pessoa da equipe lê e escreve; a conversa é sempre da academia de quem pede. */
@ApiTags('team-chat')
@ApiBearerAuth()
@Controller('team-chat')
export class TeamChatController {
  constructor(private readonly chat: TeamChatService) {}

  @Get('messages')
  @AllowAuthenticated()
  @ApiOperation({ summary: 'Mensagens do chat da equipe (paginadas por before/after)' })
  list(@Query(new ZodValidationPipe(TeamChatListQuerySchema)) query: TeamChatListQuery,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<TeamChatPage> {
    return this.chat.list(tenant.organizationId, user.userId, query);
  }

  @Post('messages')
  @AllowAuthenticated()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Envia mensagem no chat da equipe' })
  send(@Body(new ZodValidationPipe(SendTeamMessageSchema)) body: SendTeamMessageInput,
    @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<TeamMessage> {
    return this.chat.send(tenant.organizationId, user.userId, body.body);
  }

  @Delete('messages/:id')
  @AllowAuthenticated()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Apaga a própria mensagem (lógico)' })
  async remove(@Param('id') id: string, @CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.chat.remove(tenant.organizationId, user.userId, id);
  }

  @Get('unread')
  @AllowAuthenticated()
  @ApiOperation({ summary: 'Quantas mensagens de outras pessoas chegaram depois da última leitura' })
  unread(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<TeamChatUnread> {
    return this.chat.unread(tenant.organizationId, user.userId);
  }

  @Post('read')
  @AllowAuthenticated()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Marca o chat como lido agora' })
  async read(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.chat.markRead(tenant.organizationId, user.userId);
  }
}
