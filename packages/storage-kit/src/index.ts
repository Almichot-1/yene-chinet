import { randomUUID } from 'crypto';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * storage-kit (design Sections 2.4 M6, 4.2): private buckets in MinIO/S3,
 * pre-signed upload and download URLs, file type and size checks.
 * File metadata is owned by the calling service (Supply: KYC files,
 * Trip: proof photos, Order: cargo photos and contract PDFs).
 */

export type FileKind = 'image' | 'document' | 'pdf';

export interface FilePolicy {
  allowedTypes: string[];
  maxBytes: number;
}

export const FILE_POLICIES: Record<FileKind, FilePolicy> = {
  image: { allowedTypes: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 5 * 1024 * 1024 },
  document: { allowedTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], maxBytes: 10 * 1024 * 1024 },
  pdf: { allowedTypes: ['application/pdf'], maxBytes: 20 * 1024 * 1024 },
};

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export class FilePolicyError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'FilePolicyError';
  }
}

export function checkFile(kind: FileKind, contentType: string, sizeBytes: number): void {
  const policy = FILE_POLICIES[kind];
  if (!policy.allowedTypes.includes(contentType)) {
    throw new FilePolicyError(`File type ${contentType} is not allowed for ${kind}`, 'FILE_TYPE_NOT_ALLOWED');
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    throw new FilePolicyError('File size must be a positive number of bytes', 'FILE_SIZE_INVALID');
  }
  if (sizeBytes > policy.maxBytes) {
    throw new FilePolicyError(`File is larger than ${policy.maxBytes} bytes`, 'FILE_TOO_LARGE');
  }
}

/** Magic-byte sniffing (ported from the old backend utils/imageMagicBytes.ts). */
export function sniffContentType(head: Uint8Array): string | null {
  const b = head;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf';
  return null;
}

export interface StorageConfig {
  /** Endpoint the services use (e.g. http://minio:9000). */
  endpoint: string;
  /** Endpoint the clients can reach, used in pre-signed URLs (e.g. http://localhost:9100). */
  publicEndpoint?: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  forcePathStyle?: boolean;
  uploadUrlTtlSeconds?: number;
  downloadUrlTtlSeconds?: number;
}

export function storageConfigFromEnv(env: NodeJS.ProcessEnv = process.env, bucketVar = 'S3_BUCKET'): StorageConfig {
  return {
    endpoint: env.S3_ENDPOINT ?? 'http://localhost:9100',
    publicEndpoint: env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT ?? 'http://localhost:9100',
    region: env.S3_REGION ?? 'us-east-1',
    accessKeyId: env.S3_ACCESS_KEY ?? 'minioadmin',
    secretAccessKey: env.S3_SECRET_KEY ?? 'minioadmin',
    bucket: env[bucketVar] ?? 'yc-files',
    forcePathStyle: (env.S3_FORCE_PATH_STYLE ?? 'true') !== 'false',
  };
}

export interface PresignedUpload {
  fileId: string;
  key: string;
  bucket: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
}

export class StorageKit {
  private readonly client: S3Client;
  private readonly signer: S3Client;

  constructor(private readonly cfg: StorageConfig) {
    const base = {
      region: cfg.region,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
      forcePathStyle: cfg.forcePathStyle ?? true,
    };
    this.client = new S3Client({ ...base, endpoint: cfg.endpoint });
    this.signer = new S3Client({ ...base, endpoint: cfg.publicEndpoint ?? cfg.endpoint });
  }

  get bucket(): string {
    return this.cfg.bucket;
  }

  async ensureBucket(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.cfg.bucket }));
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.cfg.bucket }));
    }
  }

  /** Builds a key like `kyc/<ownerId>/<uuid>.jpg`. */
  buildKey(prefix: string, ownerId: string, contentType: string): { fileId: string; key: string } {
    const fileId = randomUUID();
    const ext = EXT[contentType] ?? 'bin';
    const safePrefix = prefix.replace(/[^a-z0-9/_-]/gi, '');
    const safeOwner = ownerId.replace(/[^a-z0-9_-]/gi, '');
    return { fileId, key: `${safePrefix}/${safeOwner}/${fileId}.${ext}` };
  }

  /** Checks policy, then returns a pre-signed PUT URL. The caller stores the key as the file ID. */
  async presignUpload(opts: {
    kind: FileKind;
    prefix: string;
    ownerId: string;
    contentType: string;
    sizeBytes: number;
  }): Promise<PresignedUpload> {
    checkFile(opts.kind, opts.contentType, opts.sizeBytes);
    const { fileId, key } = this.buildKey(opts.prefix, opts.ownerId, opts.contentType);
    const ttl = this.cfg.uploadUrlTtlSeconds ?? 600;
    const uploadUrl = await getSignedUrl(
      this.signer,
      new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, ContentType: opts.contentType, ContentLength: opts.sizeBytes }),
      { expiresIn: ttl },
    );
    return {
      fileId,
      key,
      bucket: this.cfg.bucket,
      uploadUrl,
      method: 'PUT',
      headers: { 'Content-Type': opts.contentType },
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    };
  }

  /** Short-lived signed GET URL (KYC: design asks for short-lived URLs). */
  async presignDownload(key: string, ttlSeconds?: number): Promise<string> {
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }), {
      expiresIn: ttlSeconds ?? this.cfg.downloadUrlTtlSeconds ?? 300,
    });
  }

  /**
   * After the client uploads, confirm the object exists, its size fits the policy,
   * and its first bytes match an allowed type. Deletes the object when it does not.
   */
  async verifyUploaded(key: string, kind: FileKind): Promise<{ sizeBytes: number; contentType: string }> {
    const head = await this.client.send(new HeadObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
    const size = Number(head.ContentLength ?? 0);
    const obj = await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key, Range: 'bytes=0-15' }));
    const bytes = obj.Body ? await (obj.Body as any).transformToByteArray() : new Uint8Array();
    const sniffed = sniffContentType(bytes);
    try {
      if (!sniffed) throw new FilePolicyError('File content does not match an allowed type', 'FILE_CONTENT_INVALID');
      checkFile(kind, sniffed, size);
    } catch (err) {
      await this.delete(key).catch(() => undefined);
      throw err;
    }
    return { sizeBytes: size, contentType: sniffed };
  }

  /** Server-side upload (e.g. generated contract PDFs). */
  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, Body: body, ContentType: contentType }));
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
  }

  /** Readiness probe. */
  async ping(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.cfg.bucket }));
  }
}
