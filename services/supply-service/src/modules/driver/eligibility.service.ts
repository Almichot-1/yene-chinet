import { Injectable } from '@nestjs/common';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { computeEligibility, EligibilityResult, vehicleIsVerified } from './eligibility';

type Db = PrismaService | Tx;

/** Recomputes and stores drivers.is_eligible_for_matching (old syncDriverEligibility). */
@Injectable()
export class EligibilityService {
  constructor(private readonly prisma: PrismaService) {}

  async load(db: Db, driverId: string) {
    return db.driver.findUnique({
      where: { id: driverId },
      include: { activeVehicle: true, documents: true },
    });
  }

  async sync(driverId: string, db: Db = this.prisma): Promise<EligibilityResult | null> {
    let driver = await this.load(db, driverId);
    if (!driver) return null;

    // Defensive auto-assign (old behaviour): no active vehicle but owns an active one.
    if (!driver.activeVehicleId) {
      const owned = await db.vehicle.findFirst({ where: { ownerDriverId: driverId, status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } });
      if (owned) {
        await db.driver.update({ where: { id: driverId }, data: { activeVehicleId: owned.id } });
        await db.vehicle.update({ where: { id: owned.id }, data: { currentDriverId: driverId } });
        driver = await this.load(db, driverId);
        if (!driver) return null;
      }
    }

    // Keep the vehicle verification flag in step with its documents.
    if (driver.activeVehicle) {
      const verified = vehicleIsVerified(driver.documents, driver.activeVehicle.id);
      const next = verified ? 'VERIFIED' : driver.activeVehicle.verificationStatus === 'REJECTED' ? 'REJECTED' : 'PENDING';
      if (next !== driver.activeVehicle.verificationStatus) {
        await db.vehicle.update({ where: { id: driver.activeVehicle.id }, data: { verificationStatus: next } });
        driver.activeVehicle.verificationStatus = next;
      }
    }

    const result = computeEligibility(driver);
    if (driver.isEligibleForMatching !== result.eligible) {
      await db.driver.update({ where: { id: driverId }, data: { isEligibleForMatching: result.eligible } });
    }
    return result;
  }
}
