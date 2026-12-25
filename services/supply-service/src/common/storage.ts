import { ApiError } from '@yc/contracts';
import { FileKind, FilePolicyError, StorageKit, storageConfigFromEnv } from '@yc/storage-kit';
import { config } from '../config';

export const STORAGE = Symbol('STORAGE');

/** Thin wrapper so tests can swap object storage and policy errors become 400s. */
export interface KycStorage {
  presignUpload(opts: { kind: FileKind; prefix: string; ownerId: string; contentType: string; sizeBytes: number }): Promise<unknown>;
  verify(key: string, kind: FileKind): Promise<{ sizeBytes: number; contentType: string }>;
  downloadUrl(key: string): Promise<string | null>;
}

export class S3KycStorage implements KycStorage {
  readonly kit = new StorageKit({ ...storageConfigFromEnv(process.env), bucket: config.S3_BUCKET, downloadUrlTtlSeconds: config.KYC_URL_TTL_SECONDS });

  async presignUpload(opts: { kind: FileKind; prefix: string; ownerId: string; contentType: string; sizeBytes: number }) {
    try {
      return await this.kit.presignUpload(opts);
    } catch (err) {
      throw mapStorageError(err);
    }
  }
  async verify(key: string, kind: FileKind) {
    if (!config.STORAGE_ENABLED) return { sizeBytes: 0, contentType: 'application/octet-stream' };
    try {
      return await this.kit.verifyUploaded(key, kind);
    } catch (err) {
      throw mapStorageError(err);
    }
  }
  async downloadUrl(key: string) {
    try {
      return await this.kit.presignDownload(key, config.KYC_URL_TTL_SECONDS);
    } catch {
      return null;
    }
  }
}

export function mapStorageError(err: unknown): Error {
  if (err instanceof FilePolicyError) return ApiError.badRequest(err.message, undefined, err.code);
  const anyErr = err as any;
  if (anyErr?.name === 'NotFound' || anyErr?.$metadata?.httpStatusCode === 404) {
    return ApiError.badRequest('Uploaded file not found. Upload the file first.', undefined, 'FILE_NOT_FOUND');
  }
  return ApiError.unavailable('Object storage is unavailable', 'STORAGE_UNAVAILABLE');
}
