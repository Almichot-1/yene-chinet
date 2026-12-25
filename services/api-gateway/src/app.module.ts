import { Injectable, MiddlewareConsumer, Module, NestModule, OnApplicationBootstrap, RequestMethod } from '@nestjs/common';
import { CorrelationMiddleware, HealthRegistry, MetricsMiddleware, ObservabilityModule } from '@yc/observability';
import { GatewayMiddleware } from './middleware/gateway.middleware';

@Injectable()
class GatewayHealth implements OnApplicationBootstrap {
  constructor(
    private readonly health: HealthRegistry,
    private readonly gw: GatewayMiddleware,
  ) {}
  onApplicationBootstrap(): void {
    this.health.register('redis', async () => {
      const r = this.gw.getRedis();
      if (!r || r.status !== 'ready') throw new Error('redis not ready');
    });
  }
}

@Module({
  imports: [ObservabilityModule.forRoot()],
  providers: [GatewayMiddleware, GatewayHealth],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, MetricsMiddleware).forRoutes('*');
    consumer
      .apply(GatewayMiddleware)
      .exclude({ path: 'health/(.*)', method: RequestMethod.ALL }, { path: 'metrics', method: RequestMethod.GET })
      .forRoutes('*');
  }
}
