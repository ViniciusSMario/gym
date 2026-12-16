import { Global, Module } from '@nestjs/common';
import { LocalStorageService } from './local-storage.service';
import { MediaUrlService } from './media-url.service';

@Global()
@Module({ providers: [LocalStorageService, MediaUrlService], exports: [LocalStorageService, MediaUrlService] })
export class StorageModule {}
