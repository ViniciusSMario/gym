import { Module } from '@nestjs/common';
import { AssessmentsModule } from '../assessments/assessments.module';
import { AuthModule } from '../auth/auth.module';
import { CertificatesModule } from '../certificates/certificates.module';
import { ContractsModule } from '../contracts/contracts.module';
import { CrossfitModule } from '../crossfit/crossfit.module';
import { ExercisesModule } from '../exercises/exercises.module';
import { FinanceModule } from '../finance/finance.module';
import { ProgressModule } from '../progress/progress.module';
import { ScheduleModule } from '../schedule/schedule.module';
import { WorkoutsModule } from '../workouts/workouts.module';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { CheckinCodeService } from './checkin-code.service';
import { MemberAppController, MemberAppStaffController, MemberAuthController } from './member-app.controller';
import { MemberAppService } from './member-app.service';
import { MemberAuthGuard } from './member-auth.guard';

@Module({
  imports: [AuthModule, WorkoutsModule, ProgressModule, AssessmentsModule, CrossfitModule, ExercisesModule, ScheduleModule, FinanceModule, ContractsModule, CertificatesModule],
  controllers: [MemberAuthController, MemberAppController, MemberAppStaffController],
  providers: [MemberAppService, CheckinCodeService, MemberAuthGuard, CsrfOriginGuard],
})
export class MemberAppModule {}
