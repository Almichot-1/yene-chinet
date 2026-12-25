import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/infra/prisma.service';
import { REDIS, SCHEDULER_PORT } from '../../src/infra/ports';
import { FakeScheduler } from './fakes';

describe('AppModule wiring', () => {
  it('resolves every provider and controller', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService).useValue({ $connect: async () => undefined, $disconnect: async () => undefined, idempotencyKey: {}, processedEvent: {} })
      .overrideProvider(REDIS).useValue({ status: 'ready', disconnect: () => undefined, on: () => undefined })
      .overrideProvider(SCHEDULER_PORT).useValue(Object.assign(new FakeScheduler(), { close: async () => undefined }))
      .compile();
    expect(moduleRef.get(PrismaService)).toBeDefined();
    await moduleRef.close();
  });
});
