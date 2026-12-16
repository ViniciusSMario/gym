import { Module } from '@nestjs/common';
import { WorkoutPlansController, WorkoutSessionsController } from './workouts.controller';
import { WorkoutsService } from './workouts.service';

@Module({ controllers: [WorkoutPlansController, WorkoutSessionsController], providers: [WorkoutsService], exports: [WorkoutsService] })
export class WorkoutsModule {}
