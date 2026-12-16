import { Module } from '@nestjs/common';
import { ExerciseMediaController, ExercisesController } from './exercises.controller';
import { ExercisesService } from './exercises.service';

@Module({ controllers: [ExercisesController, ExerciseMediaController], providers: [ExercisesService], exports: [ExercisesService] })
export class ExercisesModule {}
