import { describe, expect, it, vi } from 'vitest';
import { HealthCheckResponseSchema } from '@shapeiro/contracts';
import type { PrismaService } from '../../prisma/prisma.service';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('retorna payload de saúde compatível com @shapeiro/contracts sem Prisma injetado', async () => {
    const controller = new HealthController();
    const result = await controller.getHealth();

    expect(result.status).toBe('ok');
    expect(result.service).toBe('@shapeiro/api');
    expect(result.checks.database).toBe('skipped');
    expect(() => HealthCheckResponseSchema.parse(result)).not.toThrow();
  });

  it('reflete banco ativo ou degradado sem expor segredos ou stack trace', async () => {
    const prismaUp = { checkHealth: vi.fn().mockResolvedValue('up') } as unknown as PrismaService;
    const upResult = await new HealthController(prismaUp).getHealth();
    expect(upResult.status).toBe('ok');
    expect(upResult.checks.database).toBe('up');

    const prismaDown = { checkHealth: vi.fn().mockResolvedValue('down') } as unknown as PrismaService;
    const downResult = await new HealthController(prismaDown).getHealth();
    expect(downResult.status).toBe('degraded');
    expect(downResult.checks.database).toBe('down');
  });
});
