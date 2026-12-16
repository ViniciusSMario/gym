import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CreateUserBodySchema,
  PERMISSIONS,
  UpdateUserBodySchema,
  type CreateUserBody,
  type UpdateUserBody,
} from '@shapeiro/contracts';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser, TenantContext } from '../../common/types/request-context';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly service: UsersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.USERS_READ)
  @ApiOperation({ summary: 'Lista usuários internos da organização autenticada' })
  list(@CurrentTenant() tenant: TenantContext) { return this.service.list(tenant.organizationId); }

  @Post()
  @RequirePermissions(PERMISSIONS.USERS_CREATE)
  @ApiOperation({ summary: 'Cria usuário interno e vínculos com unidades válidas' })
  create(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(CreateUserBodySchema)) body: CreateUserBody) {
    return this.service.create(tenant.organizationId, user, body);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.USERS_UPDATE)
  @ApiOperation({ summary: 'Atualiza usuário interno da organização autenticada' })
  update(@Param('id') id: string, @CurrentTenant() tenant: TenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(UpdateUserBodySchema)) body: UpdateUserBody) {
    return this.service.update(tenant.organizationId, user, id, body);
  }
}
