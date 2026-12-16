import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [PasswordService, TokenService, AuthService, CsrfOriginGuard],
  exports: [PasswordService, TokenService, AuthService],
})
export class AuthModule {}
