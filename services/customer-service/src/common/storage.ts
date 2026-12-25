import { StorageKit, storageConfigFromEnv } from '@yc/storage-kit';

export const STORAGE = Symbol('STORAGE');

export const storageProvider = {
  provide: STORAGE,
  useFactory: () => new StorageKit(storageConfigFromEnv(process.env, 'S3_BUCKET')),
};
