import { applyDecorators, CanActivate, ExecutionContext, HttpStatus, Injectable, SetMetadata, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MODULE_CATALOG, trainingAreasOf, type ModuleKey, type TrainingAreas } from '@shapeiro/contracts';
import { ApiException } from '../exceptions/api.exception';
import { PrismaService } from '../../prisma/prisma.service';
import type { RequestWithContext } from '../types/request-context';

export const REQUIRE_MODULE_KEY = 'shapeiro:requireModule';

/**
 * Módulo desligado pelo dono = rota fechada (ADR-024). Roda depois da autenticação (da equipe ou do aluno),
 * por isso o guard entra junto do decorator, e não como guard global.
 */
@Injectable()
export class ModuleEnabledGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const key = this.reflector.getAllAndOverride<ModuleKey | undefined>(REQUIRE_MODULE_KEY, [context.getHandler(), context.getClass()]);
    if (!key) return true;
    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const organizationId = request.user?.organizationId ?? request.member?.organizationId;
    if (!organizationId) return true; // sem sessão: quem barra é o guard de autenticação
    const enabled = await this.prisma.organizationModule.count({ where: { organizationId, moduleKey: key, enabled: true } });
    if (!enabled) {
      const name = MODULE_CATALOG.find((m) => m.key === key)?.name ?? key;
      throw new ApiException(HttpStatus.FORBIDDEN, 'MODULE_DISABLED', `${name} está desligado nesta academia. O dono liga em Configurações → Módulos.`);
    }
    return true;
  }
}

export const RequireModule = (key: ModuleKey) => applyDecorators(SetMetadata(REQUIRE_MODULE_KEY, key), UseGuards(ModuleEnabledGuard));

export const REQUIRE_TRAINING_AREA_KEY = 'shapeiro:requireTrainingArea';
type TrainingArea = keyof TrainingAreas;
const AREA_LABEL: Record<TrainingArea, string> = { workouts: 'musculação', crossfit: 'CrossFit' };

/**
 * Professor só grava (cria, edita, apaga) na área das especialidades dele; ler continua livre (ADR-024).
 * Dono, gestor e professor sem especialidade cadastrada passam direto.
 */
@Injectable()
export class TrainingAreaGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const area = this.reflector.getAllAndOverride<TrainingArea | undefined>(REQUIRE_TRAINING_AREA_KEY, [context.getHandler(), context.getClass()]);
    const request = context.switchToHttp().getRequest<RequestWithContext>();
    if (!area || !request.user || ['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
    const unitId = request.tenant?.unitId;
    const roleCode = (unitId && request.user.unitRoleOverrides[unitId]?.roleCode) || request.user.roleCode;
    if (roleCode !== 'INSTRUCTOR') return true;
    const row = await this.prisma.user.findFirst({ where: { id: request.user.userId, organizationId: request.user.organizationId }, select: { specialties: true } });
    if (trainingAreasOf(roleCode, row?.specialties ?? [])[area]) return true;
    throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN',
      `Você não tem especialidade em ${AREA_LABEL[area]}. O dono ajusta as especialidades em Equipe.`);
  }
}

export const RequireTrainingArea = (area: TrainingArea) =>
  applyDecorators(SetMetadata(REQUIRE_TRAINING_AREA_KEY, area), UseGuards(TrainingAreaGuard));
