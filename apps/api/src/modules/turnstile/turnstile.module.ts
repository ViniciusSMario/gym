import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { AuthModule } from '../auth/auth.module';
import { CheckinCodeService } from '../member-app/checkin-code.service';
import { BridgeGuard, TurnstileBridgeController } from './turnstile-bridge.controller';
import { TurnstileBridgeService } from './turnstile-bridge.service';
import { TurnstileCoreModule } from './turnstile-core.module';
import { TurnstileController } from './turnstile.controller';

@Module({
  imports: [TurnstileCoreModule, AccessModule, AuthModule],
  controllers: [TurnstileController, TurnstileBridgeController],
  providers: [TurnstileBridgeService, CheckinCodeService, BridgeGuard],
  exports: [TurnstileBridgeService],
})
export class TurnstileModule {}
