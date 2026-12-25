import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { PinoNestLogger, startDefaultMetrics } from '@yc/observability';
import { AppModule } from './app.module';
import { config } from './config';
import { logger } from './infra/messaging.module';

async function bootstrap(): Promise<void> {
  startDefaultMetrics(config.SERVICE_NAME);
  // rawBody: the Chapa webhook signature is computed over the exact raw body (design 5.10, 9.3).
  const app = await NestFactory.create(AppModule, { logger: new PinoNestLogger(logger), bodyParser: true, rawBody: true });
  app.enableShutdownHooks();
  await app.listen(config.PORT, '0.0.0.0');
  logger.info({ port: config.PORT, chapaMode: config.CHAPA_MODE }, `${config.SERVICE_NAME} listening`);
}

void bootstrap();
