import { Outbox } from '@yc/kafka-kit';
import { KycService } from '../../src/modules/kyc/kyc.service';
import { EligibilityService } from '../../src/modules/driver/eligibility.service';
import { createFakePrisma } from './fake-prisma';

function setup() {
  const prisma = createFakePrisma();
  const reminders: any[] = [];
  const notified: any[] = [];
  const clients: any = { notify: async (...a: any[]) => notified.push(a) };
  const storage: any = { downloadUrl: async (k: string) => `https://signed/${k}` };
  const eligibility = new EligibilityService(prisma);
  const svc = new KycService(prisma, new Outbox('supply-service'), eligibility, clients, storage, { scheduleReminder: async (j: any) => void reminders.push(j) });
  return { prisma, svc, reminders, notified };
}

async function seedDriver(prisma: any) {
  await prisma.rejectionReason.create({ data: { code: 'DOCUMENT_UNREADABLE', label: 'Unreadable', appliesTo: 'ANY', active: true } });
  await prisma.driver.create({ data: { id: 'd1', fullName: 'Abebe' } });
  const v = await prisma.vehicle.create({ data: { id: 'v1', ownerDriverId: 'd1', plateNumber: 'AA1', vehicleType: 'PICKUP', capacityKg: 1000 } });
  await prisma.driver.update({ where: { id: 'd1' }, data: { activeVehicleId: v.id } });
  const mk = (type: string, vehicleId: string | null = null) => prisma.driverDocument.create({ data: { driverId: 'd1', type, vehicleId, fileKey: `kyc/d1/${type}.jpg`, slot: `d1:${vehicleId ?? '-'}:${type}:SINGLE` } });
  return {
    nid: await mk('NATIONAL_ID'),
    lic: await mk('DRIVER_LICENSE'),
    reg: await mk('VEHICLE_REGISTRATION', 'v1'),
    ins: await mk('VEHICLE_INSURANCE', 'v1'),
  };
}

const open = (svc: KycService, type: any, documentIds: string[], extra: any = {}) =>
  svc.open({ type, ownerType: 'DRIVER', ownerId: 'd1', documentIds, openedBy: 'd1', openedByRole: 'DRIVER', ...extra });

describe('KycService', () => {
  it('opens a case, publishes supply.kyc_submitted and refuses a second open case', async () => {
    const { prisma, svc } = setup();
    const docs = await seedDriver(prisma);
    const c = await open(svc, 'DRIVER_IDENTITY', [docs.nid.id]);
    expect(c.status).toBe('SUBMITTED');
    expect(prisma.tables.outboxEvent.map((e: any) => e.eventType)).toContain('supply.kyc_submitted');
    await expect(open(svc, 'DRIVER_IDENTITY', [docs.nid.id])).rejects.toMatchObject({ status: 409, code: 'KYC_CASE_OPEN' });
  });

  it('rejects a case with the wrong documents', async () => {
    const { prisma, svc } = setup();
    const docs = await seedDriver(prisma);
    await expect(open(svc, 'DRIVER_IDENTITY', [docs.lic.id])).rejects.toMatchObject({ status: 422, code: 'KYC_DOCUMENTS_MISSING' });
    await expect(open(svc, 'VEHICLE_INSURANCE', [docs.ins.id])).rejects.toMatchObject({ code: 'VEHICLE_REQUIRED' });
  });

  it('approval updates the driver in the same transaction and makes them eligible', async () => {
    const { prisma, svc, reminders } = setup();
    const d = await seedDriver(prisma);
    const cases = [
      await open(svc, 'DRIVER_IDENTITY', [d.nid.id]),
      await open(svc, 'DRIVER_LICENSE', [d.lic.id]),
      await open(svc, 'VEHICLE_REGISTRATION', [d.reg.id], { vehicleId: 'v1' }),
      await open(svc, 'VEHICLE_INSURANCE', [d.ins.id], { vehicleId: 'v1' }),
    ];
    const expiry = new Date(Date.now() + 200 * 86_400_000);
    for (const c of cases) await svc.decide(c.id, 'admin1', 'APPROVED', { expiresAt: c.type === 'VEHICLE_INSURANCE' ? expiry : null });

    const driver = await prisma.driver.findUnique({ where: { id: 'd1' } });
    expect(driver.approvalStatus).toBe('VERIFIED');
    expect(driver.kycStatus).toBe('APPROVED');
    expect(driver.isEligibleForMatching).toBe(true);
    expect((await prisma.vehicle.findUnique({ where: { id: 'v1' } })).verificationStatus).toBe('VERIFIED');
    expect(reminders).toEqual([{ vehicleId: 'v1', driverId: 'd1', expiresAt: expiry.toISOString() }]);
    expect(prisma.tables.kycReview.filter((r: any) => r.toStatus === 'UNDER_REVIEW')).toHaveLength(4);
    expect(prisma.tables.outboxEvent.filter((e: any) => e.eventType === 'supply.kyc_approved')).toHaveLength(4);
  });

  it('never overwrites a decision', async () => {
    const { prisma, svc } = setup();
    const d = await seedDriver(prisma);
    const c = await open(svc, 'DRIVER_IDENTITY', [d.nid.id]);
    await svc.decide(c.id, 'admin1', 'REJECTED', { reasonCode: 'DOCUMENT_UNREADABLE' });
    await expect(svc.decide(c.id, 'admin2', 'APPROVED', {})).rejects.toMatchObject({ status: 409 });
    expect(prisma.tables.kycDecision).toHaveLength(1);
    expect((await prisma.driverDocument.findUnique({ where: { id: d.nid.id } })).status).toBe('REJECTED');
    expect((await prisma.driver.findUnique({ where: { id: 'd1' } })).approvalStatus).toBe('REJECTED');
    // Resubmission opens a NEW case linked to the rejected one.
    const again = await open(svc, 'DRIVER_IDENTITY', [d.nid.id]);
    expect(again.id).not.toBe(c.id);
    expect(again.resubmissionOf).toBe(c.id);
  });

  it('a rejection needs a known reason code', async () => {
    const { prisma, svc } = setup();
    const d = await seedDriver(prisma);
    const c = await open(svc, 'DRIVER_IDENTITY', [d.nid.id]);
    await expect(svc.decide(c.id, 'a', 'REJECTED', {})).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    await expect(svc.decide(c.id, 'a', 'REJECTED', { reasonCode: 'NOPE' })).rejects.toMatchObject({ code: 'UNKNOWN_REASON' });
  });

  it('INFO_REQUESTED goes back to SUBMITTED on resubmit (same case) and notifies the owner', async () => {
    const { prisma, svc, notified } = setup();
    const d = await seedDriver(prisma);
    const c = await open(svc, 'DRIVER_LICENSE', [d.lic.id]);
    await svc.decide(c.id, 'admin1', 'INFO_REQUESTED', { notes: 'Back side please' });
    expect(notified[0][0]).toBe('kyc_info_requested');
    const re = await open(svc, 'DRIVER_LICENSE', [d.lic.id]);
    expect(re.id).toBe(c.id);
    expect(re.status).toBe('SUBMITTED');
  });

  it('creates one agent commission when every case of a task is approved', async () => {
    const { prisma, svc } = setup();
    const d = await seedDriver(prisma);
    await prisma.agent.create({ data: { id: 'ag1', status: 'ACTIVE' } });
    const task = await prisma.onboardingTask.create({ data: { agentId: 'ag1', driverId: 'd1', status: 'SUBMITTED' } });
    const extra = { agentId: 'ag1', taskId: task.id, openedBy: 'ag1', openedByRole: 'AGENT' };
    const c1 = await open(svc, 'DRIVER_IDENTITY', [d.nid.id], extra);
    const c2 = await open(svc, 'DRIVER_LICENSE', [d.lic.id], extra);
    expect((await svc.decide(c1.id, 'admin', 'APPROVED', {})).commissionCreated).toBe(false);
    expect((await svc.decide(c2.id, 'admin', 'APPROVED', {})).commissionCreated).toBe(true);
    expect(prisma.tables.commission).toHaveLength(1);
    expect(prisma.tables.commission[0].amountSantim).toBe(20000);
    expect((await prisma.onboardingTask.findUnique({ where: { id: task.id } })).status).toBe('APPROVED');
    const ev = prisma.tables.outboxEvent.find((e: any) => e.eventType === 'supply.agent_commission_created');
    expect(ev.payload.payload).toMatchObject({ agentId: 'ag1', driverId: 'd1', amountSantim: 20000 });
  });

  it('admin opening a case moves it to UNDER_REVIEW and returns signed URLs', async () => {
    const { prisma, svc } = setup();
    const d = await seedDriver(prisma);
    const c = await open(svc, 'DRIVER_IDENTITY', [d.nid.id]);
    const view = await svc.adminGet(c.id, 'admin1');
    expect(view.status).toBe('UNDER_REVIEW');
    expect(view.files[0].url).toBe('https://signed/kyc/d1/NATIONAL_ID.jpg');
  });
});
