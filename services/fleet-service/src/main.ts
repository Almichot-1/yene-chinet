import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { PinoNestLogger, startDefaultMetrics } from '@yc/observability';
import { AppModule } from './app.module';
import { config } from './config';
import { logger } from './infra/messaging.module';

async function bootstrap(): Promise<void> {
  startDefaultMetrics(config.SERVICE_NAME);
  const app = await NestFactory.create(AppModule, { logger: new PinoNestLogger(logger), bodyParser: true });
  app.enableShutdownHooks();
  // Services sit behind the API Gateway, which owns the public /api/v1 prefix (design 8.2).
  await app.listen(config.PORT, '0.0.0.0');
  logger.info({ port: config.PORT }, `${config.SERVICE_NAME} listening`);
}

void bootstrap();
