import { Injectable, Inject } from '@nestjs/common';
import { ApiError } from '@yc/contracts';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { KycStorage, STORAGE } from '../../common/storage';
import { isVehicleDoc, slotOf } from '../../common/enums';

export interface LinkDocumentInput {
  driverId: string;
  type: string;
  side?: string;
  fileKey: string;
  vehicleId?: string | null;
  expiresAt?: Date | null;
  issuedAt?: Date | null;
  uploadedBy: string;
}

/** driver_documents: links an uploaded object (storage-kit key) to a document slot. */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE) private readonly storage: KycStorage,
  ) {}

  /** Checks the key belongs to this owner's prefix and the object passes the file policy. */
  async verifyKey(fileKey: string, ownerId: string, prefix = 'kyc') {
    if (!fileKey.startsWith(`${prefix}/${ownerId}/`) || fileKey.includes('..')) {
      throw ApiError.forbidden('File does not belong to this account', 'FILE_NOT_OWNED');
    }
    return this.storage.verify(fileKey, 'document');
  }

  async link(input: LinkDocumentInput, db: PrismaService | Tx = this.prisma) {
    const side = input.side ?? 'SINGLE';
    if (isVehicleDoc(input.type) && !input.vehicleId) {
      throw ApiError.badRequest('vehicleId is required for vehicle documents', undefined, 'VEHICLE_REQUIRED');
    }
    if (input.vehicleId) {
      const v = await db.vehicle.findUnique({ where: { id: input.vehicleId }, select: { ownerDriverId: true } });
      if (!v) throw ApiError.notFound('Vehicle not found', 'VEHICLE_NOT_FOUND');
      if (v.ownerDriverId && v.ownerDriverId !== input.driverId) throw ApiError.forbidden('Vehicle belongs to another driver');
    }
    const slot = slotOf(input.driverId, isVehicleDoc(input.type) ? input.vehicleId : null, input.type, side);
    // Re-uploading a slot re-enters review (old behaviour: status back to pending).
    const doc = await db.driverDocument.upsert({
      where: { slot },
      create: {
        driverId: input.driverId,
        vehicleId: isVehicleDoc(input.type) ? input.vehicleId ?? null : null,
        type: input.type,
        side,
        slot,
        fileKey: input.fileKey,
        expiresAt: input.expiresAt ?? null,
        issuedAt: input.issuedAt ?? null,
        uploadedBy: input.uploadedBy,
      },
      update: {
        fileKey: input.fileKey,
        status: 'PENDING',
        rejectionReason: null,
        expiresAt: input.expiresAt ?? null,
        issuedAt: input.issuedAt ?? null,
        uploadedBy: input.uploadedBy,
      },
    });
    await db.driver.updateMany({ where: { id: input.driverId, approvalStatus: 'REJECTED' }, data: { approvalStatus: 'PENDING' } });
    return doc;
  }

  async view(doc: { id: string; type: string; side: string; vehicleId: string | null; status: string; rejectionReason: string | null; fileKey: string; expiresAt: Date | null; createdAt: Date }) {
    return {
      id: doc.id,
      type: doc.type,
      side: doc.side,
      vehicleId: doc.vehicleId,
      status: doc.status,
      rejectionReason: doc.rejectionReason,
      fileKey: doc.fileKey,
      fileUrl: await this.storage.downloadUrl(doc.fileKey),
      expiresAt: doc.expiresAt?.toISOString() ?? null,
      createdAt: doc.createdAt.toISOString(),
    };
  }
}
