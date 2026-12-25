import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { StorageKit, storageConfigFromEnv } from '@yc/storage-kit';
import { config } from '../config';
import { logger } from '../infra/messaging.module';

/** Proof photos live in the private bucket yc-proofs; the trip stores only keys (design 5.9). */
@Injectable()
export class StorageService implements OnApplicationBootstrap {
  readonly kit = new StorageKit({ ...storageConfigFromEnv(process.env), bucket: config.S3_BUCKET });

  async onApplicationBootstrap(): Promise<void> {
    if (config.NODE_ENV === 'test') return;
    this.kit.ensureBucket().catch((err) => logger.warn({ err: err?.message }, 'Could not ensure proof bucket'));
  }
}
