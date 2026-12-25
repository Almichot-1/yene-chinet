import { ArgumentMetadata, Injectable, PipeTransform } from '@nestjs/common';
import { z, ZodTypeAny } from 'zod';
import { ApiError } from './errors';

/**
 * Success envelope. Kept compatible with the old backend (`success`, `data`,
 * `message`) so the apps change as little as possible. Lists add
 * `meta { page, limit, total }` (design Section 8.1).
 */
export interface PageMeta {
  page: number;
  limit: number;
  total: number;
}

export interface SuccessBody<T> {
  success: true;
  data: T;
  message?: string;
  meta?: PageMeta;
}

export const ok = <T>(data: T, message?: string): SuccessBody<T> => ({
  success: true,
  data,
  ...(message ? { message } : {}),
});

export const paged = <T>(items: T[], meta: PageMeta, message?: string): SuccessBody<T[]> => ({
  success: true,
  data: items,
  meta,
  ...(message ? { message } : {}),
});

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export interface PageParams {
  page: number;
  limit: number;
  skip: number;
  take: number;
}

export function parsePage(query: Record<string, unknown> | undefined): PageParams {
  const { page, limit } = pageQuerySchema.parse({ page: query?.page, limit: query?.limit });
  return { page, limit, skip: (page - 1) * limit, take: limit };
}

/** Validates and parses with a Zod schema. Throws a 400 in the design error format. */
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodTypeAny) {}
  transform(value: unknown, _metadata: ArgumentMetadata) {
    const result = this.schema.safeParse(value);
    if (!result.success) throw result.error;
    return result.data;
  }
}

/** Shorthand: `@Body(zod(schema)) body: z.infer<typeof schema>` */
export const zod = (schema: ZodTypeAny) => new ZodValidationPipe(schema);

export function parseOrThrow<S extends ZodTypeAny>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw r.error;
  return r.data;
}

/** Throws 404 when value is null/undefined. */
export function assertFound<T>(value: T | null | undefined, message = 'Not found', code = 'NOT_FOUND'): T {
  if (value === null || value === undefined) throw ApiError.notFound(message, code);
  return value;
}

@Injectable()
export class NoopPipe implements PipeTransform {
  transform(v: unknown) {
    return v;
  }
}
