import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { ApiError } from '@yc/contracts';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { pickLanguage, render } from './render';
import { ALL_SEED_TEMPLATES, Category, Channel } from './templates.seed';

export interface ResolvedTemplate {
  key: string;
  category: Category;
  channels: Channel[];
  inboxType: string;
  language: string;
  title: string;
  body: string;
}

@Injectable()
export class TemplatesService implements OnApplicationBootstrap {
  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      const n = await this.seed();
      if (n) logger.info({ created: n }, 'Seeded notification templates');
    } catch (err: any) {
      logger.error({ err: err?.message }, 'Template seed failed');
    }
  }

  /** Idempotent: creates missing templates and missing language texts; never overwrites admin edits. */
  async seed(): Promise<number> {
    let created = 0;
    for (const t of ALL_SEED_TEMPLATES()) {
      const tpl = await this.prisma.template.upsert({
        where: { key: t.key },
        create: { key: t.key, description: t.description, category: t.category, channels: t.channels, inboxType: t.inboxType },
        update: {},
      });
      for (const [language, text] of Object.entries(t.texts)) {
        const exists = await this.prisma.templateVersion.findFirst({ where: { templateId: tpl.id, language } });
        if (exists) continue;
        await this.prisma.templateVersion.create({ data: { templateId: tpl.id, language, version: 1, title: text.title, body: text.body } });
        created += 1;
      }
    }
    return created;
  }

  /**
   * Picks the newest version in the best language and renders it.
   * Returns null when the template does not exist.
   */
  async resolve(key: string, data: Record<string, unknown>, ...languages: (string | null | undefined)[]): Promise<ResolvedTemplate | null> {
    const tpl = await this.prisma.template.findUnique({ where: { key }, include: { versions: { orderBy: { version: 'desc' } } } });
    if (!tpl || !tpl.versions.length) return null;
    const language = pickLanguage([...new Set(tpl.versions.map((v) => v.language))], ...languages);
    const v = tpl.versions.find((x) => x.language === language)!;
    return {
      key,
      category: tpl.category as Category,
      channels: tpl.channels as Channel[],
      inboxType: tpl.inboxType,
      language,
      title: render(v.title, data),
      body: render(v.body, data),
    };
  }

  async list() {
    const rows = await this.prisma.template.findMany({ orderBy: { key: 'asc' }, include: { versions: { orderBy: { version: 'desc' } } } });
    return rows.map((t) => {
      const latest: Record<string, { version: number; title: string; body: string; updatedAt: Date }> = {};
      for (const v of t.versions) if (!latest[v.language]) latest[v.language] = { version: v.version, title: v.title, body: v.body, updatedAt: v.createdAt };
      return { key: t.key, description: t.description, category: t.category, channels: t.channels, inboxType: t.inboxType, languages: latest };
    });
  }

  /** PUT /admin/notifications/templates/:key — adds a new version for one language (old versions are kept). */
  async edit(key: string, input: { language: string; title: string; body: string; channels?: Channel[]; category?: Category; description?: string }, adminId: string) {
    for (const text of [input.title, input.body]) {
      if (/<script|\$\{|`/i.test(text)) throw ApiError.badRequest('Templates may only contain plain text and {{placeholders}}', undefined, 'TEMPLATE_INVALID');
    }
    return this.prisma.$transaction(async (tx) => {
      const tpl = await tx.template.upsert({
        where: { key },
        create: { key, description: input.description ?? null, category: input.category ?? 'GENERAL', channels: input.channels ?? ['in_app', 'push'] },
        update: {
          ...(input.channels ? { channels: input.channels } : {}),
          ...(input.category ? { category: input.category } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
        },
      });
      const last = await tx.templateVersion.findFirst({ where: { templateId: tpl.id, language: input.language }, orderBy: { version: 'desc' } });
      const version = await tx.templateVersion.create({
        data: { templateId: tpl.id, language: input.language, version: (last?.version ?? 0) + 1, title: input.title, body: input.body, createdBy: adminId },
      });
      return { key, category: tpl.category, channels: tpl.channels, language: version.language, version: version.version, title: version.title, body: version.body };
    });
  }
}
