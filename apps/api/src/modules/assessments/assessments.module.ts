import { Module } from '@nestjs/common';
import { AssessmentPhotoController, AssessmentsController } from './assessments.controller';
import { AssessmentsService } from './assessments.service';

@Module({ controllers: [AssessmentsController, AssessmentPhotoController], providers: [AssessmentsService], exports: [AssessmentsService] })
export class AssessmentsModule {}
