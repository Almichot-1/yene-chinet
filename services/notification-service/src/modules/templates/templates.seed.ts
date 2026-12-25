import { locales } from './legacy-locales';

export type Channel = 'in_app' | 'push' | 'sms' | 'email';
export type Category = 'OTP' | 'MONEY' | 'GENERAL';

export interface SeedTemplate {
  key: string;
  description: string;
  category: Category;
  channels: Channel[];
  inboxType: string;
  /** language -> { title, body } with {{placeholders}} */
  texts: Record<string, { title: string; body: string }>;
}

export const LANGUAGES = ['en', 'am', 'om', 'ti'] as const;

/** Old `{name}` placeholders become `{{name}}` (design 5.11). */
export const toMustache = (s: string): string => s.replace(/\{(\w+)\}/g, '{{$1}}');

/** Builds per-language texts from a legacy title/body key pair (missing languages fall back to en at render time). */
function legacy(titleKey: string, bodyKey: string): Record<string, { title: string; body: string }> {
  const out: Record<string, { title: string; body: string }> = {};
  for (const lang of LANGUAGES) {
    const dict = locales[lang] ?? {};
    const title = dict[`push_title_${titleKey}`];
    const body = dict[`push_body_${bodyKey}`];
    if (title && body) out[lang] = { title: toMustache(title), body: toMustache(body) };
  }
  return out;
}

const en = (title: string, body: string) => ({ en: { title, body } });

/**
 * Design template keys (5.11) plus the platform keys used by the services.
 * Where the old backend had a translated text for the same moment, it is reused.
 */
export const DESIGN_TEMPLATES: SeedTemplate[] = [
  { key: 'otp_code', description: 'OTP code (register, login, reset)', category: 'OTP', channels: ['sms'], inboxType: 'system',
    texts: {
      en: { title: 'Verification code', body: 'Your Yene-Chinet verification code is {{code}}. It expires in {{minutes}} minutes.' },
      am: { title: 'የማረጋገጫ ኮድ', body: 'የየኔ ጭነት ማረጋገጫ ኮድዎ {{code}} ነው። በ{{minutes}} ደቂቃ ውስጥ ጊዜው ያልፋል።' },
      om: { title: 'Koodii mirkaneessaa', body: 'Koodiin mirkaneessaa Yene-Chinet keessan {{code}} dha. Daqiiqaa {{minutes}} keessatti dhumata.' },
      ti: { title: 'ኮድ ምርግጋጽ', body: 'ኮድ ምርግጋጽ የነ ጭነት {{code}} እዩ። ኣብ {{minutes}} ደቒቕ ይውዳእ።' },
    } },
  { key: 'account_created', description: 'Account created by an agent or admin (start link)', category: 'GENERAL', channels: ['sms'], inboxType: 'system',
    texts: en('Welcome to Yene-Chinet', 'Hello {{name}}, a Yene-Chinet {{role}} account was created for you. Open the app and log in with this phone number to start.') },
  { key: 'org_invite', description: 'Fleet organization invite', category: 'GENERAL', channels: ['sms', 'email'], inboxType: 'system',
    texts: en('Fleet invitation', 'You were invited to join {{orgName}} on Yene-Chinet. Open the fleet portal to accept (invite {{inviteId}}).') },
  { key: 'order_created', description: 'Order created and priced', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'status_update',
    texts: en('Order created', 'Your order {{requestNo}} was created. Total: {{totalEtb}} ETB.') },
  { key: 'payment_received', description: 'Payment succeeded', category: 'MONEY', channels: ['in_app', 'push', 'sms'], inboxType: 'payment',
    texts: en('Payment received', 'We received your payment of {{amountEtb}} ETB. We are finding a driver now.') },
  { key: 'payment_failed', description: 'Payment failed', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'payment',
    texts: en('Payment failed', 'Your payment did not go through. Please try again.') },
  { key: 'refund_processed', description: 'Refund done', category: 'MONEY', channels: ['in_app', 'push', 'sms'], inboxType: 'payment',
    texts: en('Refund processed', 'A refund of {{amountEtb}} ETB was sent back to you.') },
  { key: 'offer_new', description: 'New job offer for a driver', category: 'GENERAL', channels: ['push', 'in_app'], inboxType: 'offer_update',
    texts: en('New job offer', 'A new load is waiting for you. Accept it before it expires.') },
  { key: 'driver_assigned', description: 'Customer: a driver accepted', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'trip_update',
    texts: legacy('offer_accepted', 'offer_accepted') },
  { key: 'job_assigned', description: 'Driver: job assigned', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'trip_update',
    texts: legacy('job_assigned', 'job_assigned') },
  { key: 'no_driver_found', description: 'Matching exhausted', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'status_update',
    texts: en('No driver found', 'We could not find a driver yet. You can search again or cancel for a full refund.') },
  { key: 'trip_started', description: 'Driver is on the way', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'trip_update',
    texts: legacy('driver_on_the_way', 'driver_on_the_way') },
  { key: 'cargo_picked_up', description: 'Cargo picked up', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'trip_update',
    texts: legacy('cargo_picked_up', 'cargo_picked_up') },
  { key: 'trip_delivered', description: 'Delivered (customer)', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'trip_update',
    texts: legacy('delivery_confirmed', 'delivery_confirmed') },
  { key: 'receipt_confirmed', description: 'Delivered and confirmed (driver)', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'trip_update',
    texts: legacy('receipt_confirmed', 'receipt_confirmed') },
  { key: 'order_cancelled', description: 'Order cancelled', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'status_update',
    texts: en('Order cancelled', 'Order {{orderRef}} was cancelled.{{refundNote}}') },
  { key: 'driver_cancelled', description: 'Driver cancelled, re-matching', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'trip_update',
    texts: legacy('driver_cancelled', 'driver_cancelled') },
  { key: 'earnings_credited', description: 'Wallet credited', category: 'MONEY', channels: ['in_app', 'push', 'sms'], inboxType: 'payment',
    texts: en('Earnings credited', '{{amountEtb}} ETB was added to your wallet.') },
  { key: 'withdrawal_requested', description: 'Withdrawal requested', category: 'MONEY', channels: ['in_app', 'sms'], inboxType: 'payment',
    texts: en('Withdrawal requested', 'Your withdrawal request of {{amountEtb}} ETB was received.') },
  { key: 'withdrawal_approved', description: 'Withdrawal approved', category: 'MONEY', channels: ['in_app', 'push', 'sms'], inboxType: 'payment',
    texts: en('Withdrawal approved', 'Your withdrawal of {{amountEtb}} ETB was approved.') },
  { key: 'withdrawal_paid', description: 'Withdrawal paid', category: 'MONEY', channels: ['in_app', 'push', 'sms'], inboxType: 'payment',
    texts: en('Withdrawal paid', 'Your withdrawal of {{amountEtb}} ETB was paid. Reference: {{reference}}.') },
  { key: 'withdrawal_rejected', description: 'Withdrawal rejected', category: 'MONEY', channels: ['in_app', 'push', 'sms'], inboxType: 'payment',
    texts: en('Withdrawal rejected', 'Your withdrawal of {{amountEtb}} ETB was rejected. {{reason}}') },
  { key: 'commission_created', description: 'Agent commission', category: 'MONEY', channels: ['in_app', 'push', 'sms'], inboxType: 'payment',
    texts: en('Commission earned', 'You earned a commission of {{amountEtb}} ETB for an approved driver.') },
  { key: 'kyc_approved', description: 'KYC approved', category: 'GENERAL', channels: ['in_app', 'push', 'sms'], inboxType: 'verification',
    texts: en('Verification approved', 'Your documents were approved. You can now go online.') },
  { key: 'kyc_rejected', description: 'KYC rejected', category: 'GENERAL', channels: ['in_app', 'push', 'sms'], inboxType: 'verification',
    texts: en('Verification rejected', 'Your documents were not approved ({{reasonCode}}). Please upload them again.') },
  { key: 'kyc_submitted', description: 'KYC submitted', category: 'GENERAL', channels: ['in_app'], inboxType: 'verification',
    texts: en('Documents submitted', 'Your documents were submitted for review.') },
  { key: 'dispute_opened', description: 'Dispute opened', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'system',
    texts: en('Dispute opened', 'A dispute was opened for order {{orderRef}}. Our team will review it.') },
  { key: 'dispute_resolved', description: 'Dispute resolved', category: 'GENERAL', channels: ['in_app', 'push', 'sms'], inboxType: 'system',
    texts: en('Dispute resolved', 'The dispute for order {{orderRef}} was resolved: {{decision}}.') },
  { key: 'new_rating', description: 'Rating received', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'trip_update',
    texts: legacy('new_rating', 'new_rating') },
  { key: 'org_verified', description: 'Fleet org verified', category: 'GENERAL', channels: ['in_app', 'push', 'email'], inboxType: 'verification',
    texts: en('Organization verified', 'Your fleet organization was verified.') },
  { key: 'admin_message', description: 'Admin broadcast / direct message', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'system',
    texts: en('{{title}}', '{{body}}') },
  // Keys sent by order, matching and supply (found missing in the old-feature audit).
  { key: 'scheduled_reminder', description: 'T-24 h scheduled shipment reminder (order-service)', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'shipment_update',
    texts: en('Pickup tomorrow', 'Reminder: shipment {{requestNo}} is scheduled for pickup at {{pickupSchedule}}.') },
  { key: 'return_trip_suggestion', description: 'Return-trip jobs near the drop-off city (matching-service)', category: 'GENERAL', channels: ['in_app', 'push'], inboxType: 'job_offer',
    texts: en('Return trip available', '{{count}} job(s) are waiting near {{city}} for your way back.') },
  { key: 'kyc_info_requested', description: 'KYC reviewer asked for another document (supply-service)', category: 'GENERAL', channels: ['in_app', 'push', 'sms'], inboxType: 'verification',
    texts: en('More information needed', 'Please upload a new document for your {{type}} verification. {{notes}}') },
  { key: 'insurance_expiring', description: 'Vehicle insurance expires soon (supply-service)', category: 'GENERAL', channels: ['in_app', 'push', 'sms'], inboxType: 'verification',
    texts: en('Insurance expiring', 'The insurance for vehicle {{plateNumber}} expires on {{expiresAt}}. Please upload the renewed document.') },
  { key: 'insurance_expired', description: 'Vehicle insurance expired (supply-service)', category: 'GENERAL', channels: ['in_app', 'push', 'sms'], inboxType: 'verification',
    texts: en('Insurance expired', 'Your vehicle insurance has expired. You cannot receive jobs until a renewed document is approved.') },
];

/** Every legacy push text that is not already covered becomes `legacy.<bodyKey>`. */
export function legacyTemplates(): SeedTemplate[] {
  const enDict = locales.en ?? {};
  const titles = Object.keys(enDict).filter((k) => k.startsWith('push_title_')).map((k) => k.slice('push_title_'.length));
  const out: SeedTemplate[] = [];
  for (const bodyKey of Object.keys(enDict).filter((k) => k.startsWith('push_body_')).map((k) => k.slice('push_body_'.length))) {
    // Longest title key that prefixes the body key (e.g. driver_cancelled_scheduled -> driver_cancelled).
    const titleKey = titles.filter((t) => bodyKey === t || bodyKey.startsWith(`${t}_`)).sort((a, b) => b.length - a.length)[0];
    if (!titleKey) continue;
    out.push({
      key: `legacy.${bodyKey}`,
      description: `Old backend text push_body_${bodyKey}`,
      category: 'GENERAL',
      channels: ['in_app', 'push'],
      inboxType: 'status_update',
      texts: legacy(titleKey, bodyKey),
    });
  }
  return out;
}

export const ALL_SEED_TEMPLATES = (): SeedTemplate[] => [...DESIGN_TEMPLATES, ...legacyTemplates()];
