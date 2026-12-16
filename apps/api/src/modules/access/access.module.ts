import { Module } from '@nestjs/common';
import { TurnstileCoreModule } from '../turnstile/turnstile-core.module';
import { AccessController } from './access.controller';
import { AccessService } from './access.service';

@Module({
  imports: [TurnstileCoreModule],
  controllers: [AccessController],
  providers: [AccessService],
  exports: [AccessService],
})
export class AccessModule {}
