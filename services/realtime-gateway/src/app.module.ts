import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AuthKitModule } from '@yc/auth-kit';
import { HttpErrorFilter } from '@yc/contracts';
import { CorrelationMiddleware, MetricsMiddleware, ObservabilityModule } from '@yc/observability';
import { config, jwtPublicKey } from './config';
import { KafkaBridge } from './events/kafka-bridge';
import { EmitController } from './internal/emit.controller';
import { OrderDirectory } from './realtime/order-directory';
import { SocketServer } from './realtime/socket.server';

@Module({
  imports: [
    ObservabilityModule.forRoot(),
    AuthKitModule.forRoot({
      serviceName: config.SERVICE_NAME,
      publicKey: jwtPublicKey(),
      issuer: config.JWT_ISSUER,
      internalSecret: config.INTERNAL_SERVICE_SECRET,
    }),
  ],
  controllers: [EmitController],
  providers: [{ provide: APP_FILTER, useClass: HttpErrorFilter }, OrderDirectory, SocketServer, KafkaBridge],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, MetricsMiddleware).forRoutes('*');
  }
}
