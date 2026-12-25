import { Inject, Injectable } from '@nestjs/common';
import { ApiError, Languages, PageParams } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { FilePolicyError, StorageKit } from '@yc/storage-kit';
import { PrismaService, Tx } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { STORAGE } from '../../common/storage';
import { IdentityClient } from '../../common/identity.client';
import type { Address, Contact, Customer, Preference } from '../../../generated/prisma';
import { AddressInput, UpdateMeInput } from './customers.dto';

type CustomerFull = Customer & { addresses: Address[]; defaultAddress: Address | null; contacts: Contact[]; preference: Preference | null };

const INCLUDE = { addresses: { orderBy: { createdAt: 'asc' as const } }, defaultAddress: true, contacts: true, preference: true };

export interface AddressView {
  id: string;
  label: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  country: string;
  postalCode: string | null;
  latitude: number;
  longitude: number;
  isDefault: boolean;
}

export interface CustomerView {
  id: string;
  userId: string;
  fullName: string;
  email: string | null;
  phone?: string | null;
  companyName: string | null;
  tinNumber: string | null;
  isCompany: boolean;
  preferredLanguage: string;
  notificationsEnabled: boolean;
  photoKey: string | null;
  photoUrl?: string | null;
  /** Default address (old `address` field of /users/me). */
  address: AddressView | null;
  addresses: AddressView[];
  contacts: { id: string; name: string; phone: string; relation: string | null }[];
  preferredDriverIds: string[];
  createdAt: string;
  updatedAt: string;
}

const toLanguage = (v?: string | null): string => (v && (Languages as readonly string[]).includes(v) ? v : 'en');

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
    private readonly identity: IdentityClient,
    @Inject(STORAGE) private readonly storage: StorageKit,
  ) {}

  addressView(a: Address, defaultId: string | null): AddressView {
    return {
      id: a.id,
      label: a.label,
      addressLine1: a.addressLine1,
      addressLine2: a.addressLine2,
      city: a.city,
      region: a.region,
      country: a.country,
      postalCode: a.postalCode,
      latitude: a.latitude,
      longitude: a.longitude,
      isDefault: a.id === defaultId,
    };
  }

  toView(c: CustomerFull): CustomerView {
    return {
      id: c.id,
      userId: c.userId,
      fullName: c.fullName,
      email: c.email,
      companyName: c.companyName,
      tinNumber: c.tinNumber,
      isCompany: !!c.companyName,
      preferredLanguage: c.preferredLanguage,
      notificationsEnabled: c.preference?.notificationsEnabled ?? true,
      photoKey: c.photoKey,
      address: c.defaultAddress ? this.addressView(c.defaultAddress, c.defaultAddressId) : null,
      addresses: c.addresses.map((a) => this.addressView(a, c.defaultAddressId)),
      contacts: c.contacts.map((x) => ({ id: x.id, name: x.name, phone: x.phone, relation: x.relation })),
      preferredDriverIds: c.preference?.preferredDriverIds ?? [],
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    };
  }

  /**
   * Creates the empty profile (consumer of identity.user.registered). Idempotent:
   * a second call for the same user returns the existing row unchanged.
   */
  async createProfile(input: {
    userId: string;
    fullName: string;
    email?: string | null;
    locale?: string | null;
    companyName?: string | null;
    tinNumber?: string | null;
  }): Promise<{ customer: Customer; created: boolean }> {
    const existing = await this.prisma.customer.findUnique({ where: { userId: input.userId } });
    if (existing) return { customer: existing, created: false };
    try {
      const customer = await this.prisma.customer.create({
        data: {
          userId: input.userId,
          fullName: input.fullName || 'Customer',
          email: input.email ?? null,
          preferredLanguage: toLanguage(input.locale),
          companyName: input.companyName ?? null,
          tinNumber: input.tinNumber ?? null,
          preference: { create: {} },
        },
      });
      return { customer, created: true };
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const again = await this.prisma.customer.findUnique({ where: { userId: input.userId } });
        if (again) return { customer: again, created: false };
      }
      throw err;
    }
  }

  /** Loads the caller's profile, creating it on demand if the registration event has not arrived yet. */
  async getOrCreateForUser(userId: string): Promise<CustomerFull> {
    let c = await this.prisma.customer.findUnique({ where: { userId }, include: INCLUDE });
    if (!c) {
      const account = await this.identity.getAccount(userId);
      await this.createProfile({ userId, fullName: account?.fullName ?? 'Customer', email: account?.email, locale: account?.locale });
      c = await this.prisma.customer.findUnique({ where: { userId }, include: INCLUDE });
    }
    if (!c) throw ApiError.notFound('Customer profile not found', 'CUSTOMER_NOT_FOUND');
    return c;
  }

  async me(userId: string): Promise<CustomerView> {
    const c = await this.getOrCreateForUser(userId);
    const view = this.toView(c);
    const account = await this.identity.getAccount(userId);
    view.phone = account?.phone ?? null;
    view.photoUrl = await this.photoUrl(c.photoKey);
    return view;
  }

  private async photoUrl(key: string | null): Promise<string | null> {
    if (!key) return null;
    try {
      return await this.storage.presignDownload(key, 3600);
    } catch {
      return null;
    }
  }

  private async publishUpdated(tx: Tx, c: { id: string; userId: string }, changedFields: string[]): Promise<void> {
    if (!changedFields.length) return;
    await this.outbox.add(tx, 'customer.profile_updated', { customerId: c.id, userId: c.userId, changedFields }, {
      aggregateId: c.id,
      aggregateType: 'customer',
    });
  }

  async updateMe(userId: string, input: UpdateMeInput): Promise<CustomerView> {
    const current = await this.getOrCreateForUser(userId);
    // Flatten the old nested shape.
    const fullName = input.fullName ?? input.profile?.fullName;
    const email = input.email !== undefined ? input.email : input.profile?.email;
    const language = input.preferredLanguage ?? input.profile?.preferredLanguage;
    const addressPatch = input.defaultAddress !== undefined ? input.defaultAddress : input.address;

    if (input.photoKey) await this.assertOwnPhotoKey(current.id, input.photoKey);

    await this.prisma.$transaction(async (tx) => {
      const changed: string[] = [];
      const data: Record<string, unknown> = {};
      if (fullName !== undefined && fullName !== current.fullName) (data.fullName = fullName), changed.push('fullName');
      if (email !== undefined && email !== current.email) (data.email = email), changed.push('email');
      if (language !== undefined) {
        const lang = toLanguage(language);
        if (lang !== current.preferredLanguage) (data.preferredLanguage = lang), changed.push('preferredLanguage');
      }
      if (input.companyName !== undefined && input.companyName !== current.companyName) (data.companyName = input.companyName), changed.push('companyName');
      if (input.tinNumber !== undefined && input.tinNumber !== current.tinNumber) (data.tinNumber = input.tinNumber), changed.push('tinNumber');
      if (input.photoKey !== undefined && input.photoKey !== current.photoKey) (data.photoKey = input.photoKey), changed.push('photo');

      if (addressPatch !== undefined) {
        if (addressPatch === null) {
          if (current.defaultAddressId) {
            data.defaultAddressId = null;
            await tx.address.delete({ where: { id: current.defaultAddressId } });
            changed.push('address');
          }
        } else if (current.defaultAddressId) {
          await tx.address.update({ where: { id: current.defaultAddressId }, data: this.addressData(addressPatch, false) });
          changed.push('address');
        } else {
          const full = this.assertFullAddress(addressPatch);
          const created = await tx.address.create({ data: { ...this.addressData(full, true), customerId: current.id } as any });
          data.defaultAddressId = created.id;
          changed.push('address');
        }
      }

      if (Object.keys(data).length) await tx.customer.update({ where: { id: current.id }, data });
      if (input.notificationsEnabled !== undefined && input.notificationsEnabled !== (current.preference?.notificationsEnabled ?? true)) {
        await tx.preference.upsert({
          where: { customerId: current.id },
          create: { customerId: current.id, notificationsEnabled: input.notificationsEnabled },
          update: { notificationsEnabled: input.notificationsEnabled },
        });
        changed.push('notificationsEnabled');
      }
      await this.publishUpdated(tx, current, changed);
    });
    return this.me(userId);
  }

  private addressData(a: Partial<AddressInput>, create: boolean): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const k of ['label', 'addressLine1', 'addressLine2', 'city', 'region', 'country', 'postalCode', 'latitude', 'longitude'] as const) {
      if (a[k] !== undefined) out[k] = a[k];
    }
    if (create && out.country === undefined) out.country = 'Ethiopia';
    return out;
  }

  private assertFullAddress(a: Partial<AddressInput>): AddressInput {
    if (!a.addressLine1 || a.latitude === undefined || a.longitude === undefined) {
      throw ApiError.badRequest('addressLine1, latitude and longitude are required to create an address', undefined, 'ADDRESS_INCOMPLETE');
    }
    return a as AddressInput;
  }

  // ------------------------------------------------------------------ addresses

  async listAddresses(userId: string): Promise<AddressView[]> {
    const c = await this.getOrCreateForUser(userId);
    return c.addresses.map((a) => this.addressView(a, c.defaultAddressId));
  }

  async addAddress(userId: string, input: AddressInput): Promise<AddressView> {
    const c = await this.getOrCreateForUser(userId);
    if (c.addresses.length >= 50) throw ApiError.unprocessable('Too many saved addresses (max 50)', 'ADDRESS_LIMIT');
    const created = await this.prisma.$transaction(async (tx) => {
      const a = await tx.address.create({ data: { ...this.addressData(input, true), customerId: c.id } as any });
      const makeDefault = input.makeDefault || !c.defaultAddressId;
      if (makeDefault) await tx.customer.update({ where: { id: c.id }, data: { defaultAddressId: a.id } });
      await this.publishUpdated(tx, c, ['addresses']);
      return { a, makeDefault };
    });
    return this.addressView(created.a, created.makeDefault ? created.a.id : c.defaultAddressId);
  }

  async updateAddress(userId: string, id: string, input: Partial<AddressInput>): Promise<AddressView> {
    const c = await this.getOrCreateForUser(userId);
    const own = c.addresses.find((a) => a.id === id);
    if (!own) throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');
    const updated = await this.prisma.$transaction(async (tx) => {
      const a = await tx.address.update({ where: { id }, data: this.addressData(input, false) });
      if (input.makeDefault) await tx.customer.update({ where: { id: c.id }, data: { defaultAddressId: id } });
      await this.publishUpdated(tx, c, ['addresses']);
      return a;
    });
    return this.addressView(updated, input.makeDefault ? id : c.defaultAddressId);
  }

  async removeAddress(userId: string, id: string): Promise<void> {
    const c = await this.getOrCreateForUser(userId);
    if (!c.addresses.some((a) => a.id === id)) throw ApiError.notFound('Address not found', 'ADDRESS_NOT_FOUND');
    await this.prisma.$transaction(async (tx) => {
      if (c.defaultAddressId === id) await tx.customer.update({ where: { id: c.id }, data: { defaultAddressId: null } });
      await tx.address.delete({ where: { id } });
      await this.publishUpdated(tx, c, ['addresses']);
    });
  }

  // ------------------------------------------------------------------ photo (storage-kit)

  async photoUploadUrl(userId: string, contentType: string, sizeBytes: number) {
    const c = await this.getOrCreateForUser(userId);
    try {
      return await this.storage.presignUpload({ kind: 'image', prefix: 'profile', ownerId: c.id, contentType, sizeBytes });
    } catch (err) {
      if (err instanceof FilePolicyError) throw ApiError.badRequest(err.message, undefined, err.code);
      throw ApiError.unavailable('File storage is unavailable', 'STORAGE_UNAVAILABLE');
    }
  }

  private async assertOwnPhotoKey(customerId: string, key: string): Promise<void> {
    if (!key.startsWith(`profile/${customerId.replace(/[^a-z0-9_-]/gi, '')}/`)) {
      throw ApiError.forbidden('This file does not belong to you', 'FILE_NOT_OWNED');
    }
  }

  async setPhoto(userId: string, fileKey: string): Promise<CustomerView> {
    const c = await this.getOrCreateForUser(userId);
    await this.assertOwnPhotoKey(c.id, fileKey);
    try {
      await this.storage.verifyUploaded(fileKey, 'image');
    } catch (err) {
      if (err instanceof FilePolicyError) throw ApiError.badRequest(err.message, undefined, err.code);
      throw ApiError.badRequest('Uploaded file not found', undefined, 'FILE_NOT_FOUND');
    }
    const oldKey = c.photoKey;
    await this.prisma.$transaction(async (tx) => {
      await tx.customer.update({ where: { id: c.id }, data: { photoKey: fileKey } });
      await this.publishUpdated(tx, c, ['photo']);
    });
    if (oldKey && oldKey !== fileKey) await this.storage.delete(oldKey).catch(() => undefined);
    return this.me(userId);
  }

  async getPhoto(userId: string): Promise<{ photoKey: string | null; photoUrl: string | null }> {
    const c = await this.getOrCreateForUser(userId);
    return { photoKey: c.photoKey, photoUrl: await this.photoUrl(c.photoKey) };
  }

  async removePhoto(userId: string): Promise<void> {
    const c = await this.getOrCreateForUser(userId);
    if (!c.photoKey) return;
    const key = c.photoKey;
    await this.prisma.$transaction(async (tx) => {
      await tx.customer.update({ where: { id: c.id }, data: { photoKey: null } });
      await this.publishUpdated(tx, c, ['photo']);
    });
    await this.storage.delete(key).catch((err) => logger.warn({ err: err?.message }, 'Photo delete failed'));
  }

  // ------------------------------------------------------------------ contacts + preferred drivers

  async addContact(userId: string, input: { name: string; phone: string; relation?: string | null }) {
    const c = await this.getOrCreateForUser(userId);
    const contact = await this.prisma.contact.create({ data: { customerId: c.id, name: input.name, phone: input.phone, relation: input.relation ?? null } });
    return { id: contact.id, name: contact.name, phone: contact.phone, relation: contact.relation };
  }

  async listContacts(userId: string) {
    return (await this.getOrCreateForUser(userId)).contacts.map((x) => ({ id: x.id, name: x.name, phone: x.phone, relation: x.relation }));
  }

  async removeContact(userId: string, id: string): Promise<void> {
    const c = await this.getOrCreateForUser(userId);
    const r = await this.prisma.contact.deleteMany({ where: { id, customerId: c.id } });
    if (r.count === 0) throw ApiError.notFound('Contact not found', 'CONTACT_NOT_FOUND');
  }

  async preferredDrivers(userId: string): Promise<string[]> {
    return (await this.getOrCreateForUser(userId)).preference?.preferredDriverIds ?? [];
  }

  async setPreferredDriver(userId: string, driverId: string, add: boolean): Promise<string[]> {
    const c = await this.getOrCreateForUser(userId);
    const current = new Set(c.preference?.preferredDriverIds ?? []);
    if (add) current.add(driverId);
    else current.delete(driverId);
    const ids = [...current];
    await this.prisma.$transaction(async (tx) => {
      await tx.preference.upsert({ where: { customerId: c.id }, create: { customerId: c.id, preferredDriverIds: ids }, update: { preferredDriverIds: ids } });
      await this.publishUpdated(tx, c, ['preferredDrivers']);
    });
    return ids;
  }

  // ------------------------------------------------------------------ internal + admin

  async getByUserId(userId: string): Promise<CustomerView> {
    const c = await this.prisma.customer.findUnique({ where: { userId }, include: INCLUDE });
    if (!c) throw ApiError.notFound('Customer not found', 'CUSTOMER_NOT_FOUND');
    return this.toView(c);
  }

  async getById(id: string): Promise<CustomerView> {
    const c = await this.prisma.customer.findFirst({ where: { OR: [{ id }, { userId: id }] }, include: INCLUDE });
    if (!c) throw ApiError.notFound('Customer not found', 'CUSTOMER_NOT_FOUND');
    const view = this.toView(c);
    const account = await this.identity.getAccount(c.userId);
    view.phone = account?.phone ?? null;
    return view;
  }

  async listByUserIds(userIds: string[]): Promise<CustomerView[]> {
    const rows = await this.prisma.customer.findMany({ where: { userId: { in: userIds } }, include: INCLUDE });
    return rows.map((r) => this.toView(r));
  }

  /** GET /admin/customers — search by name/email/company; phone search goes through Identity. */
  async adminList(filter: { q?: string; company?: boolean }, page: PageParams) {
    const where: any = {};
    if (filter.company === true) where.companyName = { not: null };
    if (filter.company === false) where.companyName = null;
    if (filter.q) {
      const q = filter.q.trim();
      const matchedAccounts = await this.identity.listAccounts({ search: q, role: 'CUSTOMER', limit: 100 });
      where.OR = [
        { fullName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { companyName: { contains: q, mode: 'insensitive' } },
        ...(matchedAccounts.length ? [{ userId: { in: matchedAccounts.map((a) => a.id) } }] : []),
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.customer.findMany({ where, include: INCLUDE, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.customer.count({ where }),
    ]);
    const accounts = rows.length ? await this.identity.listAccounts({ ids: rows.map((r) => r.userId), limit: rows.length }) : [];
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const items = rows.map((r) => {
      const v = this.toView(r);
      const a = byId.get(r.userId);
      return { ...v, phone: a?.phone ?? null, accountStatus: a?.status ?? null };
    });
    return { items, total };
  }
}
