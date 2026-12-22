import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { FinanceModule } from '../finance/finance.module';
import { MemberImportService } from './member-import.service';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';

@Module({
  imports: [AccessModule, FinanceModule],
  controllers: [MembersController],
  providers: [MembersService, MemberImportService],
})
export class MembersModule {}
