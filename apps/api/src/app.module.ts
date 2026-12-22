import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { ApiExceptionFilter } from './common/filters/api-exception.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { ShapeiroThrottlerGuard } from './common/guards/shapeiro-throttler.guard';
import { TenantGuard } from './common/guards/tenant.guard';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { UnitsModule } from './modules/units/units.module';
import { ModulesModule } from './modules/modules/modules.module';
import { UsersModule } from './modules/users/users.module';
import { RolesModule } from './modules/roles/roles.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { AccessModule } from './modules/access/access.module';
import { BusinessRulesModule } from './modules/business-rules/business-rules.module';
import { MembersModule } from './modules/members/members.module';
import { PlansModule } from './modules/plans/plans.module';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { ExercisesModule } from './modules/exercises/exercises.module';
import { StorageModule } from './modules/storage/storage.module';
import { WorkoutsModule } from './modules/workouts/workouts.module';
import { AssessmentsModule } from './modules/assessments/assessments.module';
import { ProgressModule } from './modules/progress/progress.module';
import { HomeModule } from './modules/home/home.module';
import { TeamChatModule } from './modules/team-chat/team-chat.module';
import { ScheduleModule } from './modules/schedule/schedule.module';
import { CrossfitModule } from './modules/crossfit/crossfit.module';
import { CertificatesModule } from './modules/certificates/certificates.module';
import { ContractsModule } from './modules/contracts/contracts.module';
import { MemberAppModule } from './modules/member-app/member-app.module';
import { FinanceModule } from './modules/finance/finance.module';
import { TurnstileModule } from './modules/turnstile/turnstile.module';
import { WhatsappModule } from './modules/whatsapp/whatsapp.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const ttl = Number(configService.get<string>('RATE_LIMIT_TTL_MS') ?? 60_000);
        const limit = Number(configService.get<string>('RATE_LIMIT_DEFAULT') ?? 120);
        return {
          throttlers: [
            {
              name: 'default',
              ttl: Number.isFinite(ttl) && ttl > 0 ? ttl : 60_000,
              limit: Number.isFinite(limit) && limit > 0 ? limit : 120,
            },
            {
              name: 'loginIp',
              ttl: 60_000,
              limit: 20,
              skipIf: (context) => {
                const req = context.switchToHttp().getRequest();
                const path = (String(req.path || req.originalUrl || req.url || '').split('?')[0] ?? '').replace(/\/+$/, '').toLowerCase();
                return !path.endsWith('/auth/login');
              },
              getTracker: async (req) => String(req.ip || 'unknown'),
            },
            {
              // Teto por IP da renovação de sessão; o limite fino é por sessão (ShapeiroThrottlerGuard).
              name: 'refreshIp',
              ttl: 60_000,
              limit: 120,
              skipIf: (context) => {
                const req = context.switchToHttp().getRequest();
                const path = (String(req.path || req.originalUrl || req.url || '').split('?')[0] ?? '').replace(/\/+$/, '').toLowerCase();
                return !path.endsWith('/auth/refresh');
              },
              getTracker: async (req) => String(req.ip || 'unknown'),
            },
          ],
        };
      },
    }),
    PrismaModule,
    AuditModule,
    HealthModule,
    AuthModule,
    OrganizationsModule,
    UnitsModule,
    ModulesModule,
    UsersModule,
    RolesModule,
    OnboardingModule,
    BusinessRulesModule,
    AccessModule,
    MembersModule,
    PlansModule,
    SubscriptionsModule,
    StorageModule,
    ExercisesModule,
    WorkoutsModule,
    AssessmentsModule,
    ProgressModule,
    CrossfitModule,
    ContractsModule,
    CertificatesModule,
    MemberAppModule,
    FinanceModule,
    HomeModule,
    TeamChatModule,
    ScheduleModule,
    TurnstileModule,
    WhatsappModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter,
    },
    {
      provide: APP_GUARD,
      useClass: ShapeiroThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: TenantGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
