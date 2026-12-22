import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { redactSensitiveData } from '../../common/utils/redact';
import { PrismaService } from '../../prisma/prisma.service';

export type AuditAction =
  | 'auth.login.success'
  | 'auth.login.failed'
  | 'auth.refresh.reuse_detected'
  | 'auth.logout'
  | 'auth.password_changed'
  | 'auth.login.no_active_unit'
  | 'user.created'
  | 'user.updated'
  | 'user.deactivated'
  | 'role.created'
  | 'role.updated'
  | 'role.permissions_updated'
  | 'unit.created'
  | 'unit.updated'
  | 'unit.deactivated'
  | 'unit.default_promoted'
  | 'organization.onboarded'
  | 'organization.module_toggled'
  | 'organization.updated'
  | 'organization.pix_updated'
  | 'business_rules.updated'
  | 'member.created'
  | 'member.updated'
  | 'member.imported'
  | 'member.blocked'
  | 'member.unblocked'
  | 'plan.created'
  | 'plan.updated'
  | 'plan.deleted'
  | 'exercise.created'
  | 'exercise.updated'
  | 'exercise.deleted'
  | 'exercise.media_added'
  | 'exercise.media_removed'
  | 'workout_plan.created'
  | 'workout_plan.updated'
  | 'workout_plan.prescribed'
  | 'workout_plan.saved_as_template'
  | 'workout_plan.status_changed'
  | 'workout_plan.deleted'
  | 'workout_session.logged'
  | 'workout_session.deleted'
  | 'assessment.created'
  | 'assessment.updated'
  | 'assessment.deleted'
  | 'assessment.photo_added'
  | 'assessment.photo_removed'
  | 'member_training_profile.updated'
  | 'member_goal.created'
  | 'member_goal.updated'
  | 'member_goal.deleted'
  | 'modality.created'
  | 'modality.updated'
  | 'class_schedule.created'
  | 'class_schedule.updated'
  | 'class_schedule.removed'
  | 'class_occurrence.canceled'
  | 'class_occurrence.updated'
  | 'class_booking.created'
  | 'class_booking.canceled'
  | 'class_booking.attendance'
  | 'wod.created'
  | 'wod.updated'
  | 'wod.deleted'
  | 'wod_result.saved'
  | 'wod_result.deleted'
  | 'contract.model_saved'
  | 'contract.model_removed'
  | 'contract.signed'
  | 'contract.paper_registered'
  | 'contract.paper_undone'
  | 'certificate.sent'
  | 'certificate.approved'
  | 'certificate.rejected'
  | 'certificate.deleted'
  | 'member_app.invited'
  | 'member_app.activated'
  | 'member_app.revoked'
  | 'member_app.password_changed'
  | 'member_app.refresh_reuse_detected'
  | 'finance.charge_created'
  | 'finance.charge_canceled'
  | 'finance.pix_notice'
  | 'finance.pix_notice_dismissed'
  | 'finance.payment_received'
  | 'finance.payment_refunded'
  | 'cash.opened'
  | 'cash.movement'
  | 'cash.closed'
  | 'cash.reopened'
  | 'subscription.sold'
  | 'subscription.discount_approved'
  | 'subscription.discount_rejected'
  | 'subscription.frozen'
  | 'subscription.unfrozen'
  | 'subscription.canceled'
  | 'access.check_in'
  | 'access.denied'
  | 'access.manual_override'
  | 'turnstile.created'
  | 'turnstile.updated'
  | 'turnstile.removed'
  | 'turnstile.pairing_renewed'
  | 'turnstile.released'
  | 'turnstile.credential_enrolled'
  | 'turnstile.credential_removed'
  | 'whatsapp.connected'
  | 'whatsapp.disconnected'
  | 'whatsapp.automation_updated'
  | 'lead.created'
  | 'lead.stage_changed'
  | 'lead.deleted'
  | 'security.cross_tenant_blocked'
  | 'security.permission_denied';

export interface AuditEventInput {
  organizationId: string;
  unitId?: string | null;
  actorUserId?: string | null;
  action: AuditAction;
  resourceType: string;
  resourceId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
  /** Só para o que aconteceu antes de chegar aqui (entrada na catraca sem internet). */
  occurredAt?: Date;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Sanitiza e persiste um evento append-only em AuditLog.
   * Nunca grava senhas, tokens, cookies ou cabeçalhos de autorização.
   */
  async record(input: AuditEventInput): Promise<void> {
    const sanitizedMetadata =
      input.metadata !== undefined && input.metadata !== null
        ? (redactSensitiveData(input.metadata) as Prisma.InputJsonValue)
        : undefined;

    try {
      await this.prisma.auditLog.create({
        data: {
          organizationId: input.organizationId,
          unitId: input.unitId ?? null,
          actorUserId: input.actorUserId ?? null,
          action: input.action,
          ...(input.occurredAt ? { createdAt: input.occurredAt } : {}),
          resourceType: input.resourceType,
          resourceId: input.resourceId ?? null,
          requestId: input.requestId ?? null,
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ? input.userAgent.slice(0, 512) : null,
          metadata: sanitizedMetadata,
        },
      });
    } catch (error) {
      this.logger.error(
        JSON.stringify(
          redactSensitiveData({
            event: 'audit.record.failed',
            action: input.action,
            organizationId: input.organizationId,
            error: error instanceof Error ? error.message : 'erro desconhecido',
          }),
        ),
      );
    }
  }
}
