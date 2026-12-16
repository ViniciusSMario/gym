import { Module } from '@nestjs/common';
import { TurnstileService } from './turnstile.service';

/** Aparelhos, ordens e credenciais. Separado para o check-in da recepção poder abrir a catraca sem ciclo de módulos. */
@Module({ providers: [TurnstileService], exports: [TurnstileService] })
export class TurnstileCoreModule {}
