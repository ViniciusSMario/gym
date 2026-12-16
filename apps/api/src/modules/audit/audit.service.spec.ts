import type { ArgumentsHost } from '@nestjs/common';
import { ApiErrorEnvelopeSchema } from '@shapeiro/contracts';
import { describe, expect, it, vi } from 'vitest';
import { ApiExceptionFilter } from '../../common/filters/api-exception.filter';
import { REDACTED_VALUE, redactSensitiveData } from '../../common/utils/redact';
import type { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from './audit.service';

describe('AuditService & redactSensitiveData (UNIT-05)', () => {
  it('remove/mascara password, passwordHash, authorization, cookie e refreshToken antes de persistir', async () => {
    const createMock = vi.fn().mockResolvedValue({ id: 'aud_1' });
    const prisma = { auditLog: { create: createMock } } as unknown as PrismaService;
    const service = new AuditService(prisma);

    await service.record({
      organizationId: 'org_a',
      actorUserId: 'usr_1',
      action: 'auth.login.failed',
      resourceType: 'user',
      resourceId: 'usr_1',
      metadata: {
        password: 'plain-secret-value',
        passwordHash: '$2a$12$hashvalue',
        authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
        cookie: 'shapeiro_refresh_token=abc123',
        refreshToken: 'rt_opaque_secret',
        nested: {
          note: 'Header Bearer secret.jwt.token recebido',
          safeField: 'visivel',
        },
      },
    });

    expect(createMock).toHaveBeenCalledTimes(1);
    const savedMetadata = createMock.mock.calls[0]![0].data.metadata;
    expect(savedMetadata).toEqual({
      password: REDACTED_VALUE,
      passwordHash: REDACTED_VALUE,
      authorization: REDACTED_VALUE,
      cookie: REDACTED_VALUE,
      refreshToken: REDACTED_VALUE,
      nested: {
        note: `Header Bearer ${REDACTED_VALUE} recebido`,
        safeField: 'visivel',
      },
    });
  });

  it('lida com referências circulares sem lançar erro', () => {
    const obj: Record<string, unknown> = { safe: 1, password: 'secret' };
    obj.self = obj;

    const redacted = redactSensitiveData(obj) as Record<string, unknown>;
    expect(redacted.password).toBe(REDACTED_VALUE);
    expect(redacted.self).toBe('[CIRCULAR]');
  });

  it('ApiExceptionFilter formata erros no envelope ApiErrorEnvelope sem vazar stack trace', () => {
    const filter = new ApiExceptionFilter();
    const jsonMock = vi.fn();
    const statusMock = vi.fn().mockReturnValue({ json: jsonMock });
    const setHeaderMock = vi.fn();

    const host = {
      switchToHttp: () => ({
        getRequest: () => ({
          requestId: 'req_test_01',
          method: 'POST',
          originalUrl: '/api/v1/units',
          header: () => undefined,
        }),
        getResponse: () => ({
          status: statusMock,
          setHeader: setHeaderMock,
          getHeader: () => undefined,
        }),
      }),
    } as unknown as ArgumentsHost;

    filter.catch(new Error('DATABASE_URL=postgresql://secret_leak'), host);

    expect(statusMock).toHaveBeenCalledWith(500);
    const payload = jsonMock.mock.calls[0]![0];
    const parsed = ApiErrorEnvelopeSchema.parse(payload);
    expect(parsed.error.code).toBe('INTERNAL_ERROR');
    expect(parsed.error.requestId).toBe('req_test_01');
    expect(JSON.stringify(parsed)).not.toContain('DATABASE_URL');
    expect(JSON.stringify(parsed)).not.toContain('secret_leak');
  });
});
