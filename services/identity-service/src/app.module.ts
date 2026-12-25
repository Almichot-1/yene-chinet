import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AuthKitModule } from '@yc/auth-kit';
import { HttpErrorFilter } from '@yc/contracts';
import { CorrelationMiddleware, MetricsMiddleware, ObservabilityModule } from '@yc/observability';
import { config, jwtPublicKey } from './config';
import { MessagingModule } from './infra/messaging.module';
import { AuthController } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { GoogleService } from './modules/auth/google.service';
import { Notifier } from './modules/auth/notifier';
import { OtpService } from './modules/auth/otp.service';
import { SessionService } from './modules/auth/session.service';
import { AccountsService } from './modules/users/accounts.service';
import { UsersController } from './modules/users/users.controller';
import { AdminUsersController } from './modules/admin-users/admin-users.controller';
import { AdminUsersService } from './modules/admin-users/admin-users.service';
import { BootstrapService } from './modules/admin-users/bootstrap.service';
import { AuthCleanupService } from './modules/auth/cleanup.service';
import { InternalController } from './internal/internal.controller';

@Module({
  imports: [
    ObservabilityModule.forRoot(),
    AuthKitModule.forRoot({
      serviceName: config.SERVICE_NAME,
      publicKey: jwtPublicKey(),
      issuer: config.JWT_ISSUER,
      internalSecret: config.INTERNAL_SERVICE_SECRET,
    }),
    MessagingModule,
  ],
  controllers: [AuthController, UsersController, AdminUsersController, InternalController],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    AccountsService,
    AuthService,
    GoogleService,
    Notifier,
    OtpService,
    SessionService,
    AdminUsersService,
    BootstrapService,
    AuthCleanupService,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, MetricsMiddleware).forRoutes('*');
  }
}
