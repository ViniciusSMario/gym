import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccessModule } from '../access/access.module';
import { LocalStorageService } from '../storage/local-storage.service';
import { AutomationsService } from './automations.service';
import { LeadsService } from './leads.service';
import { LeadsController, WaMediaController, WhatsappController } from './whatsapp.controller';
import { WhatsappService } from './whatsapp.service';
import { QrCodeTransport, SimulatedTransport, WaTransport } from './whatsapp-transport';

@Module({
  imports: [AccessModule],
  controllers: [WhatsappController, LeadsController, WaMediaController],
  providers: [
    {
      provide: WaTransport,
      inject: [ConfigService, LocalStorageService],
      useFactory: (config: ConfigService, storage: LocalStorageService): WaTransport => {
        // O simulador nunca entra numa instalação de verdade: a academia acharia que está mandando mensagem
        const simulate = config.get<string>('WHATSAPP_SIMULADOR') === '1' && config.get<string>('NODE_ENV') !== 'production';
        return simulate ? new SimulatedTransport() : new QrCodeTransport(config, storage);
      },
    },
    LeadsService, WhatsappService, AutomationsService,
  ],
  exports: [WhatsappService, AutomationsService, LeadsService],
})
export class WhatsappModule {}
