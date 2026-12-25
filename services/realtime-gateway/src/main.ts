import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { PinoNestLogger, startDefaultMetrics } from '@yc/observability';
import { AppModule } from './app.module';
import { config, logger } from './config';

async function bootstrap(): Promise<void> {
  startDefaultMetrics(config.SERVICE_NAME);
  const app = await NestFactory.create(AppModule, { logger: new PinoNestLogger(logger) });
  app.enableShutdownHooks();
  // Socket.IO is attached to the same HTTP server in SocketServer.onApplicationBootstrap.
  await app.listen(config.PORT, '0.0.0.0');
  logger.info({ port: config.PORT }, 'realtime-gateway listening');
}

void bootstrap();
