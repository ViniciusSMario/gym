import { Module } from '@nestjs/common';
import { MemberWodResultsController, WodsController } from './crossfit.controller';
import { CrossfitService } from './crossfit.service';

@Module({ controllers: [WodsController, MemberWodResultsController], providers: [CrossfitService], exports: [CrossfitService] })
export class CrossfitModule {}
