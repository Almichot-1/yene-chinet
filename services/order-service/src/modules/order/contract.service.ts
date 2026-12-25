import { createHash } from 'crypto';
import { existsSync } from 'fs';
import { Injectable } from '@nestjs/common';
import { santimToEtbString } from '@yc/contracts';
import { config } from '../../config';
import { ServiceClients } from '../../infra/clients';
import { logger } from '../../infra/messaging.module';
import { PrismaService } from '../../infra/prisma.service';
import { StorageProvider } from '../../infra/storage.provider';
import type { OrderRecord } from './order.view';

const VEHICLE_LABELS: Record<string, string> = {
  PICKUP: 'Pick-up', MINI_TRUCK: 'Van', VAN: 'Van', MEDIUM_TRUCK: 'Isuzu', ISUZU: 'Isuzu', HEAVY_TRUCK: 'Sino Truck', SINO_TRUCK: 'Sino Truck',
};

export const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const fmt = (d: Date | null | undefined): string => {
  if (!d) return '-';
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Addis_Ababa', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  } catch {
    return d.toISOString();
  }
};

const address = (...parts: Array<string | null | undefined>) => parts.filter((p) => p && String(p).trim()).join(', ') || '-';

export interface ContractParties {
  customer?: { fullName?: string; phone?: string } | null;
  driver?: { fullName?: string; phone?: string } | null;
  vehicle?: { plateNumber?: string; vehicleType?: string; brand?: string; model?: string } | null;
}

/** Contract HTML (sections of the old pdf.service.ts: route, cargo, price, timeline, parties). */
export function buildContractHtml(o: OrderRecord, parties: ContractParties): string {
  const money = (s: number | null | undefined) => (s == null ? '-' : `${santimToEtbString(s)} ETB`);
  const rows = (pairs: Array<[string, unknown]>) =>
    pairs.map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v ?? '-')}</td></tr>`).join('');
  const vehicle = parties.vehicle;
  return `<!doctype html><html><head><meta charset="utf-8"/><style>
  @page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#1f1f1f}
  .page{width:210mm;min-height:297mm;padding:18px}h1{font-size:20px;margin:0 0 4px}.muted{color:#666;font-size:11px}
  .section-title{margin:16px 0 6px;font-weight:bold;font-size:13px;border-bottom:2px solid #0f766e;padding-bottom:3px}
  table{width:100%;border-collapse:collapse;font-size:12px}th{width:35%;text-align:left;color:#444;padding:4px;background:#f4f4f4}td{padding:4px}
  .sign{display:flex;gap:24px;margin-top:40px}.sign div{flex:1;border-top:1px solid #333;padding-top:4px;font-size:11px}
  </style></head><body><div class="page">
  <h1>Yene-Chinet Freight Contract</h1>
  <div class="muted">Reference ${escapeHtml(o.requestNo)} · Created ${escapeHtml(fmt(o.createdAt))} · Status ${escapeHtml(o.status)}</div>
  <div class="section-title">Route</div><table>${rows([
    ['Pickup', address(o.pickupLabel, o.pickupAddressLine1, o.pickupAddressLine2, o.pickupCity, o.pickupRegion, o.pickupCountry)],
    ['Destination', address(o.dropoffLabel, o.dropoffAddressLine1, o.dropoffAddressLine2, o.dropoffCity, o.dropoffRegion, o.dropoffCountry)],
    ['Distance', o.distanceKm != null ? `${o.distanceKm} km${o.distanceEstimated ? ' (estimated)' : ''}` : '-'],
    ['Pickup schedule', o.scheduleType === 'scheduled' ? fmt(o.pickupSchedule) : 'Instant'],
  ])}</table>
  <div class="section-title">Cargo Details</div><table>${rows([
    ['Cargo type', o.cargoType],
    ['Description', o.cargoDescription],
    ['Weight', o.weightKg != null ? `${o.weightKg} kg` : '-'],
    ['Volume', o.volumeM3 != null ? `${o.volumeM3} m3` : '-'],
    ['Vehicle', VEHICLE_LABELS[(o.vehicleCategoryCode ?? o.truckType ?? '').toUpperCase()] ?? o.vehicleCategoryCode ?? o.truckType],
    ['Handling', [o.fragile ? 'Fragile' : null, o.requiresLiftgate ? 'Liftgate' : null].filter(Boolean).join(', ') || 'Standard'],
  ])}</table>
  <div class="section-title">Price</div><table>${rows([
    ['Freight (subtotal)', money(o.subtotalSantim)],
    ['VAT', money(o.vatSantim)],
    ['Platform fee', money((o.platformFeeSantim ?? 0) + (o.roundingSantim ?? 0))],
    ['Total', money(o.totalSantim)],
  ])}</table>
  <div class="section-title">Timeline</div><table>${rows([
    ['Assigned', fmt(o.assignedAt)],
    ['Picked up', fmt(o.pickedUpAt)],
    ['Delivered', fmt(o.deliveredAt)],
    ['Customer confirmed delivery', fmt(o.customerConfirmedDeliveryAt)],
  ])}</table>
  <div class="section-title">Parties</div><table>${rows([
    ['Customer', `${parties.customer?.fullName ?? 'Customer'}${parties.customer?.phone ? ` · ${parties.customer.phone}` : ''}`],
    ['Driver', parties.driver?.fullName ? `${parties.driver.fullName}${parties.driver.phone ? ` · ${parties.driver.phone}` : ''}` : 'Pending driver assignment'],
    ['Vehicle', vehicle ? [vehicle.plateNumber, vehicle.brand, vehicle.model].filter(Boolean).join(' · ') : '-'],
  ])}</table>
  <div class="sign"><div>Customer signature</div><div>Driver signature</div><div>Yene-Chinet</div></div>
  </div></body></html>`;
}

/**
 * Contract PDF (old pdf.service.ts). Rendered with puppeteer-core and the system Chromium
 * (PUPPETEER_EXECUTABLE_PATH), stored in the yc-orders bucket. Always fire-and-forget:
 * a missing browser or storage error is logged and never blocks the order.
 */
@Injectable()
export class ContractService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageProvider,
    private readonly clients: ServiceClients,
  ) {}

  generateInBackground(orderId: string): void {
    if (!config.CONTRACTS_ENABLED) return;
    void this.generate(orderId).catch((err) => logger.warn({ orderId, err: err?.message }, 'Contract PDF generation failed'));
  }

  private async parties(o: OrderRecord): Promise<ContractParties> {
    const safe = async <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
    const [customer, driver, supplyDriver] = await Promise.all([
      safe(this.clients.identity.get<any>(`/internal/users/${o.customerId}/contact`)),
      o.driverId ? safe(this.clients.identity.get<any>(`/internal/users/${o.driverId}/contact`)) : Promise.resolve(null),
      o.driverId ? safe(this.clients.supply.get<any>(`/internal/drivers/${o.driverId}`)) : Promise.resolve(null),
    ]);
    return { customer, driver, vehicle: supplyDriver?.activeVehicle ?? null };
  }

  async generate(orderId: string): Promise<string | null> {
    const executablePath = config.PUPPETEER_EXECUTABLE_PATH;
    if (!executablePath || !existsSync(executablePath)) {
      logger.info({ orderId }, 'No Chromium available (PUPPETEER_EXECUTABLE_PATH); contract PDF skipped');
      return null;
    }
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) return null;
    const html = buildContractHtml(order, await this.parties(order));
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const puppeteer = require('puppeteer-core');
    const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] });
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(15_000);
      await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 15_000 });
      const pdf = Buffer.from(await page.pdf({ format: 'A4', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } }));
      const suffix = createHash('sha256').update(`${order.id}-${Date.now()}`).digest('hex').slice(0, 16);
      const key = `contracts/${order.id}/${order.requestNo}-${suffix}.pdf`;
      await this.storage.kit.put(key, pdf, 'application/pdf');
      await this.prisma.order.update({ where: { id: order.id }, data: { contractKey: key, contractGeneratedAt: new Date() } });
      return key;
    } finally {
      await browser.close().catch(() => undefined);
    }
  }
}
