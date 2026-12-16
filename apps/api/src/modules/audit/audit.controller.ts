import { Controller, Get, HttpStatus, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditQuerySchema, PERMISSIONS, type AuditLogListResponse, type AuditMetadata, type AuditQuery } from '@shapeiro/contracts';
import { CurrentTenant } from '../../common/decorators/current-user.decorator';
import { ApiException } from '../../common/exceptions/api.exception';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { TenantContext } from '../../common/types/request-context';
import { PrismaService } from '../../prisma/prisma.service';

@ApiTags('audit-logs')
@ApiBearerAuth()
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.AUDIT_READ)
  @ApiOperation({ summary: 'Consulta paginada de eventos de auditoria da organização autenticada' })
  async list(@CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(AuditQuerySchema)) query: AuditQuery): Promise<AuditLogListResponse> {
    if (query.cursor) {
      // Cursor precisa pertencer à organização autenticada (sem vazamento entre tenants)
      const cursorRow = await this.prisma.auditLog.findFirst({
        where: { organizationId: tenant.organizationId, id: query.cursor }, select: { id: true },
      });
      if (!cursorRow) {
        throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Cursor de paginação inválido.');
      }
    }
    const rows = await this.prisma.auditLog.findMany({
      where: { organizationId: tenant.organizationId, ...(query.action ? { action: query.action } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.take + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > query.take;
    const items = rows.slice(0, query.take).map((row) => ({
      ...row, metadata: row.metadata as AuditMetadata, createdAt: row.createdAt.toISOString(),
    }));
    return { items, nextCursor: hasMore ? items.at(-1)?.id ?? null : null };
  }
}
