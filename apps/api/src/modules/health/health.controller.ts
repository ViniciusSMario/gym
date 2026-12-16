import { Controller, Get, Optional } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { HealthCheckResponse, HealthCheckResponseSchema } from '@shapeiro/contracts';
import { Public } from '../../common/decorators/public.decorator';
import { PrismaService } from '../../prisma/prisma.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(@Optional() private readonly prisma?: PrismaService) {}

  @Public()
  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Verifica disponibilidade da API e dependências' })
  @ApiOkResponse({ description: 'Status de saúde da aplicação sem dados sensíveis' })
  async getHealth(): Promise<HealthCheckResponse> {
    const database: 'up' | 'down' | 'skipped' = this.prisma
      ? await this.prisma.checkHealth()
      : 'skipped';

    const status = database === 'down' ? 'degraded' : 'ok';

    return HealthCheckResponseSchema.parse({
      status,
      service: '@shapeiro/api',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      checks: {
        database,
        redis: 'skipped',
      },
    });
  }
}
