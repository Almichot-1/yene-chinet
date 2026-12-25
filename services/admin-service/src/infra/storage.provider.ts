import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { StorageKit, storageConfigFromEnv } from '@yc/storage-kit';
import { logger } from './messaging.module';

/** Exports (bucket yc-exports) and dispute evidence files. */
@Injectable()
export class StorageService extends StorageKit implements OnApplicationBootstrap {
  constructor() {
    super(storageConfigFromEnv(process.env, 'S3_BUCKET'));
  }

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    await this.ensureBucket().catch((err) => logger.warn({ err: err?.message }, 'Could not ensure export bucket'));
  }
}
