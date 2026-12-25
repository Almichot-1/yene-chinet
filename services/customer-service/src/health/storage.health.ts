import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { StorageKit } from '@yc/storage-kit';
import { STORAGE } from '../common/storage';
import { logger } from '../infra/messaging.module';

/** Creates the private profile bucket on startup (ignored when MinIO is not up yet). */
@Injectable()
export class StorageBootstrap implements OnApplicationBootstrap {
  constructor(@Inject(STORAGE) private readonly storage: StorageKit) {}
  async onApplicationBootstrap(): Promise<void> {
    await this.storage.ensureBucket().catch((err) => logger.warn({ err: err?.message }, 'Could not ensure storage bucket'));
  }
}
