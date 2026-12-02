import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuditModule } from '../audit/audit.module';
import { AppConfigService } from '../config/app-config.service';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { SessionsModule } from '../sessions/sessions.module';
import { UsersModule } from '../users/users.module';
import { AuthCookiesService } from './auth-cookies.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { BreachedPasswordService } from './breached-password.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { SigninLockoutService } from './signin-lockout.service';

@Module({
  imports: [
    UsersModule,
    SessionsModule,
    AuditModule,
    RateLimitModule,
    JwtModule.registerAsync({
      global: true,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        secret: config.get('JWT_ACCESS_SECRET'),
        signOptions: { expiresIn: config.get('JWT_ACCESS_TTL_SECONDS'), algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthCookiesService,
    JwtAuthGuard,
    SigninLockoutService,
    BreachedPasswordService,
  ],
  exports: [JwtAuthGuard],
})
export class AuthModule {}
