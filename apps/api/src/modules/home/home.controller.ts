import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { HomeSummary } from '@shapeiro/contracts';
import { CurrentTenant, CurrentUser } from '../../common/decorators/current-user.decorator';
import { AllowAuthenticated } from '../../common/decorators/require-permissions.decorator';
import type { AuthenticatedUser, TenantContext } from '../../common/types/request-context';
import { HomeService } from './home.service';

@ApiTags('home')
@ApiBearerAuth()
@Controller('home')
export class HomeController {
  constructor(private readonly home: HomeService) {}

  /** Qualquer pessoa da equipe abre; cada bloco depende da permissão de quem pede. */
  @Get()
  @AllowAuthenticated()
  @ApiOperation({ summary: 'Início da equipe: entradas, recepção, acompanhamento dos alunos e números do mês' })
  summary(@CurrentTenant() tenant: TenantContext, @CurrentUser() user: AuthenticatedUser): Promise<HomeSummary> {
    return this.home.summary(tenant.organizationId, user);
  }
}
