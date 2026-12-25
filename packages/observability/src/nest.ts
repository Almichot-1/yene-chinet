import {
  Controller,
  DynamicModule,
  Get,
  Injectable,
  LoggerService,
  Module,
  NestMiddleware,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Logger } from 'pino';
import { collectDefaultMetrics, Counter, Histogram, Registry } from 'prom-client';
import { Headers, newRequestId, runWithContext } from './context';

/** Reads/creates X-Request-Id and X-Correlation-Id and runs the request inside a context. */
@Injectable()
export class CorrelationMiddleware implements NestMiddleware {
  use(req: any, res: any, next: () => void): void {
    const requestId = (req.headers[Headers.REQUEST_ID] as string) || newRequestId();
    const correlationId = (req.headers[Headers.CORRELATION_ID] as string) || requestId;
    req.headers[Headers.REQUEST_ID] = requestId;
    req.headers[Headers.CORRELATION_ID] = correlationId;
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Correlation-Id', correlationId);
    runWithContext({ requestId, correlationId }, next);
  }
}

/** Adapts a pino logger to Nest's LoggerService. */
export class PinoNestLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}
  log(message: any, context?: string) {
    this.logger.info({ context }, String(message));
  }
  error(message: any, trace?: string, context?: string) {
    this.logger.error({ context, trace }, String(message));
  }
  warn(message: any, context?: string) {
    this.logger.warn({ context }, String(message));
  }
  debug(message: any, context?: string) {
    this.logger.debug({ context }, String(message));
  }
  verbose(message: any, context?: string) {
    this.logger.trace({ context }, String(message));
  }
}

// ---------------------------------------------------------------- metrics

export const metricsRegistry = new Registry();
let defaultMetricsStarted = false;

export const httpRequestDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
  registers: [metricsRegistry],
});

export const eventsProcessed = new Counter({
  name: 'events_processed_total',
  help: 'Kafka events processed by this service',
  labelNames: ['eventType', 'result'],
  registers: [metricsRegistry],
});

export function startDefaultMetrics(service: string): void {
  if (defaultMetricsStarted) return;
  defaultMetricsStarted = true;
  metricsRegistry.setDefaultLabels({ service });
  collectDefaultMetrics({ register: metricsRegistry });
}

@Injectable()
export class MetricsMiddleware implements NestMiddleware {
  use(req: any, res: any, next: () => void): void {
    const end = httpRequestDuration.startTimer();
    res.on('finish', () => {
      const route = req.route?.path ?? req.baseUrl ?? 'unknown';
      end({ method: req.method, route, status: String(res.statusCode) });
    });
    next();
  }
}

// ---------------------------------------------------------------- health

export type HealthCheck = () => Promise<void>;

export const HEALTH_CHECKS = Symbol('HEALTH_CHECKS');

@Injectable()
export class HealthRegistry {
  private readonly checks = new Map<string, HealthCheck>();
  register(name: string, check: HealthCheck): void {
    this.checks.set(name, check);
  }
  async run(): Promise<Record<string, 'up' | string>> {
    const results: Record<string, string> = {};
    for (const [name, check] of this.checks) {
      try {
        await Promise.race([
          check(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000)),
        ]);
        results[name] = 'up';
      } catch (err: any) {
        results[name] = `down: ${err?.message ?? 'error'}`;
      }
    }
    return results;
  }
}

/** /health/live, /health/ready and /metrics (design Section 10.3). */
@Controller()
export class HealthController {
  constructor(private readonly registry: HealthRegistry) {}

  @Get('health/live')
  live() {
    return { status: 'ok' };
  }

  @Get('health/ready')
  async ready() {
    const checks = await this.registry.run();
    const ok = Object.values(checks).every((v) => v === 'up');
    if (!ok) throw new ServiceUnavailableException({ status: 'not_ready', checks });
    return { status: 'ready', checks };
  }

  @Get('metrics')
  async metrics(@Res() res: any) {
    res.setHeader('Content-Type', metricsRegistry.contentType);
    res.send(await metricsRegistry.metrics());
  }
}

@Module({})
export class ObservabilityModule {
  static forRoot(): DynamicModule {
    return {
      module: ObservabilityModule,
      global: true,
      controllers: [HealthController],
      providers: [HealthRegistry],
      exports: [HealthRegistry],
    };
  }
}
