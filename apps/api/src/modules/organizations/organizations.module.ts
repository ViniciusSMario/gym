import { Module } from '@nestjs/common';
import { BrandingController } from './branding.controller';
import { BrandingService } from './branding.service';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';

@Module({
  controllers: [OrganizationsController, BrandingController],
  providers: [OrganizationsService, BrandingService],
  exports: [OrganizationsService],
})
export class OrganizationsModule {}
