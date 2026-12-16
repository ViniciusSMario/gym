import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super({
      log:
        process.env.NODE_ENV === 'development'
          ? ['warn', 'error']
          : ['error'],
    });
  }

  async onModuleInit(): Promise<void> {
    if (process.env.PRISMA_SKIP_CONNECT === 'true') {
      return;
    }
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.$disconnect();
    } catch (error) {
      this.logger.warn(
        `Falha ao encerrar conexão Prisma: ${error instanceof Error ? error.message : 'erro desconhecido'}`,
      );
    }
  }

  async checkHealth(): Promise<'up' | 'down'> {
    try {
      await this.organization.findFirst({ select: { id: true } });
      return 'up';
    } catch {
      return 'down';
    }
  }
}
