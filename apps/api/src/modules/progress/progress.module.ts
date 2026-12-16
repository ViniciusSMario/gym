import { Module } from '@nestjs/common';
import { MemberGoalsController, MemberProgressController } from './progress.controller';
import { ProgressService } from './progress.service';

@Module({ controllers: [MemberProgressController, MemberGoalsController], providers: [ProgressService], exports: [ProgressService] })
export class ProgressModule {}
