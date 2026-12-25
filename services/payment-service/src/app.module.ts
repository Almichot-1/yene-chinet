import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthKitModule } from '@yc/auth-kit';
import { HttpErrorFilter, IDEMPOTENCY_STORE, IdempotencyInterceptor, prismaIdempotencyStore } from '@yc/contracts';
import { readPem } from '@yc/config';
import { CorrelationMiddleware, MetricsMiddleware, ObservabilityModule } from '@yc/observability';
import { config } from './config';
import { PeerClients } from './infra/clients';
import { MessagingModule } from './infra/messaging.module';
import { PrismaService } from './infra/prisma.service';
import { PaymentEventsConsumer } from './events/consumers/payment-events.consumer';
import { InternalController } from './internal/internal.controller';
import { PaymentAdminController } from './modules/admin/admin.controller';
import { ChapaGateway, LiveChapaGateway, MockChapaGateway } from './modules/payments/chapa.gateway';
import { PaymentsController } from './modules/payments/payments.controller';
import { CHAPA_GATEWAY, PaymentsService } from './modules/payments/payments.service';
import { ReconciliationService } from './modules/payments/reconciliation.service';
import { LedgerService } from './modules/wallet/ledger.service';
import { SettlementService } from './modules/wallet/settlement.service';
import { WalletController } from './modules/wallet/wallet.controller';
import { WalletService } from './modules/wallet/wallet.service';

export const chapaGatewayFactory = (prisma: PrismaService): ChapaGateway =>
  config.CHAPA_MODE === 'live'
    ? new LiveChapaGateway()
    : new MockChapaGateway(async (txRef) => {
        const attempt = await prisma.paymentAttempt.findUnique({ where: { txRef } });
        if (!attempt) return null;
        const p = await prisma.payment.findUnique({ where: { id: attempt.paymentId } });
        return p ? { amountSantim: p.amountSantim, currency: p.currency } : null;
      });

@Module({
  imports: [
    ObservabilityModule.forRoot(),
    AuthKitModule.forRoot({
      serviceName: config.SERVICE_NAME,
      publicKey: readPem(config.JWT_PUBLIC_KEY, config.JWT_PUBLIC_KEY_FILE),
      issuer: config.JWT_ISSUER,
      internalSecret: config.INTERNAL_SERVICE_SECRET,
    }),
    MessagingModule,
  ],
  controllers: [PaymentsController, WalletController, PaymentAdminController, InternalController],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    { provide: IDEMPOTENCY_STORE, useFactory: (p: PrismaService) => prismaIdempotencyStore(p.idempotencyKey), inject: [PrismaService] },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    { provide: CHAPA_GATEWAY, useFactory: chapaGatewayFactory, inject: [PrismaService] },
    PeerClients,
    LedgerService,
    PaymentsService,
    SettlementService,
    WalletService,
    ReconciliationService,
    PaymentEventsConsumer,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, MetricsMiddleware).forRoutes('*');
  }
}
