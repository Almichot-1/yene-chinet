import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { StorageKit, storageConfigFromEnv } from '@yc/storage-kit';
import { logger } from './messaging.module';

/** Bucket yc-orders: cargo photos and contract PDFs (CONVENTIONS 9). */
@Injectable()
export class StorageProvider implements OnApplicationBootstrap {
  readonly kit = new StorageKit(storageConfigFromEnv(process.env, 'S3_BUCKET'));

  async onApplicationBootstrap(): Promise<void> {
    await this.kit.ensureBucket().catch((err) => logger.warn({ err: err?.message }, 'Could not ensure storage bucket'));
  }
}
