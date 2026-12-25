import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { PinoNestLogger, startDefaultMetrics } from '@yc/observability';
import { AppModule } from './app.module';
import { config } from './config';
import { logger } from './middleware/gateway.middleware';

async function bootstrap(): Promise<void> {
  startDefaultMetrics(config.SERVICE_NAME);
  // bodyParser off: request bodies are streamed to the upstream service untouched
  // (the Chapa webhook signature needs the raw body).
  const app = await NestFactory.create(AppModule, { logger: new PinoNestLogger(logger), bodyParser: false });
  const origins = config.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors({
    origin: origins.includes('*') && config.NODE_ENV !== 'production' ? true : origins,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-Id', 'X-Correlation-Id'],
    exposedHeaders: ['X-Request-Id', 'X-Correlation-Id', 'Retry-After', 'Idempotent-Replayed'],
    maxAge: 600,
  });
  const http = app.getHttpAdapter().getInstance();
  http.set('trust proxy', 1); // behind the ingress (design 10.2)
  http.disable('x-powered-by');
  // Security headers (replaces the old helmet setup; design 9.2 A05). JSON API only, so a strict CSP.
  http.use((_req: any, res: any, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    if (config.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  app.enableShutdownHooks();
  await app.listen(config.PORT, '0.0.0.0');
  logger.info({ port: config.PORT }, 'api-gateway listening');
}

void bootstrap();
