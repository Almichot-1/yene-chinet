import { readFile } from 'fs/promises';
import path from 'path';
import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import nodemailer, { Transporter } from 'nodemailer';
import { maskEmail, maskPhone } from '@yc/observability';
import { config } from '../../config';
import { logger } from '../../infra/messaging.module';

export interface SendResult {
  providerRef?: string;
  /** Tokens the provider reported as dead (push only). */
  invalidTokens?: string[];
  /** True when nothing was sent because the channel is not configured (counts as SKIPPED). */
  skipped?: boolean;
  detail?: string;
}

export interface SmsSender {
  send(to: string, text: string): Promise<SendResult>;
}
export interface PushSender {
  send(tokens: string[], title: string, body: string, data: Record<string, string>, highPriority: boolean): Promise<SendResult>;
}
export interface EmailSender {
  send(to: string, subject: string, text: string): Promise<SendResult>;
}

export const SMS_SENDER = Symbol('SMS_SENDER');
export const PUSH_SENDER = Symbol('PUSH_SENDER');
export const EMAIL_SENDER = Symbol('EMAIL_SENDER');

/** Ethiopian number -> 2519XXXXXXXX (old normalizeEthiopianPhone, without the plus). */
export function toMsisdn(phone: string): string {
  const p = phone.replace(/[\s-]/g, '');
  if (/^\+2519\d{8}$/.test(p)) return p.slice(1);
  if (/^2519\d{8}$/.test(p)) return p;
  if (/^09\d{8}$/.test(p)) return `251${p.slice(1)}`;
  if (/^9\d{8}$/.test(p)) return `251${p}`;
  throw new Error('Invalid Ethiopian phone number');
}

/** mySMSEthiopia (ported from the old utils/auth.helper.ts sendSms). Retries are handled by the delivery queue. */
@Injectable()
export class MySmsEthiopiaSender implements SmsSender {
  async send(to: string, text: string): Promise<SendResult> {
    if (config.SMS_PROVIDER === 'log') {
      logger.info({ phone: maskPhone(to), chars: text.length }, 'SMS (log provider): message not sent');
      return { providerRef: 'log', detail: 'logged' };
    }
    if (!config.MYSMSETHIOPIA_API_KEY) throw new Error('MYSMSETHIOPIA_API_KEY is not configured');
    const res = await axios.post(
      `${config.MYSMSETHIOPIA_BASE_URL}/sms/send`,
      { msisdn: toMsisdn(to), text },
      { headers: { KEY: config.MYSMSETHIOPIA_API_KEY }, timeout: 10_000 },
    );
    const data = res.data ?? {};
    if (data.status !== 'success' && data.sent !== true) throw new Error(`mySMSEthiopia rejected the message (${res.status})`);
    return { providerRef: String(data.message_id ?? data.id ?? 'sent') };
  }
}

const HIGH_IMPORTANCE_CHANNEL_ID = 'yene_chinet_high_importance';

/** Firebase Cloud Messaging (ported from the old services/fcm.service.ts). Disabled when no service account is set. */
@Injectable()
export class FcmSender implements PushSender {
  private init?: Promise<boolean>;

  private ensureInit(): Promise<boolean> {
    if (this.init) return this.init;
    this.init = (async () => {
      try {
        let account: Record<string, unknown>;
        if (config.FIREBASE_SERVICE_ACCOUNT_JSON) account = JSON.parse(config.FIREBASE_SERVICE_ACCOUNT_JSON);
        else if (config.FIREBASE_SERVICE_ACCOUNT_PATH) account = JSON.parse(await readFile(path.resolve(process.cwd(), config.FIREBASE_SERVICE_ACCOUNT_PATH), 'utf8'));
        else {
          logger.warn('FCM: no Firebase service account configured — push disabled');
          return false;
        }
        if (getApps().length === 0) initializeApp({ credential: cert(account as any) });
        return true;
      } catch (err: any) {
        logger.error({ err: err?.message }, 'FCM: init failed');
        return false;
      }
    })();
    return this.init;
  }

  async send(tokens: string[], title: string, body: string, data: Record<string, string>, highPriority: boolean): Promise<SendResult> {
    if (!tokens.length) return { skipped: true, detail: 'no device tokens' };
    if (!(await this.ensureInit())) return { skipped: true, detail: 'push not configured' };
    const res = await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title, body },
      data,
      ...(highPriority
        ? { android: { priority: 'high', notification: { channelId: HIGH_IMPORTANCE_CHANNEL_ID, sound: 'default', priority: 'max', visibility: 'public' } } }
        : {}),
    });
    const invalidTokens: string[] = [];
    res.responses.forEach((r, i) => {
      if (!r.success && r.error?.code === 'messaging/registration-token-not-registered') invalidTokens.push(tokens[i]);
    });
    if (res.successCount === 0 && invalidTokens.length < tokens.length) throw new Error(`FCM: all ${tokens.length} sends failed`);
    return { providerRef: `fcm:${res.successCount}/${tokens.length}`, invalidTokens };
  }
}

/** SMTP email (Mailpit in local Compose). Disabled when SMTP_HOST is not set. */
@Injectable()
export class SmtpSender implements EmailSender {
  private transporter?: Transporter;

  async send(to: string, subject: string, text: string): Promise<SendResult> {
    if (!config.SMTP_HOST) return { skipped: true, detail: 'email not configured' };
    this.transporter ??= nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      ...(config.SMTP_USER ? { auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } } : {}),
    });
    const info = await this.transporter.sendMail({ from: config.EMAIL_FROM, to, subject, text });
    logger.info({ email: maskEmail(to) }, 'Email sent');
    return { providerRef: info.messageId };
  }
}
