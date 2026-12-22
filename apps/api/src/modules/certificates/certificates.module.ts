import { Module } from '@nestjs/common';
import { CertificatesController, MemberDocumentFileController } from './certificates.controller';
import { CertificatesService } from './certificates.service';

@Module({ controllers: [CertificatesController, MemberDocumentFileController], providers: [CertificatesService], exports: [CertificatesService] })
export class CertificatesModule {}
