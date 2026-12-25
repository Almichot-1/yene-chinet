import { describe, it, expect } from 'vitest';
import {
  isMobileMoneyPayout,
  payoutMethodLabel,
  payoutReferenceLabel,
  payoutReferencePlaceholder,
  payoutReferenceField,
  payoutReference,
  payoutAccountSummary,
} from './payoutDisplay';

describe('payoutDisplay', () => {
  describe('isMobileMoneyPayout', () => {
    it('detects mobile money payouts', () => {
      expect(isMobileMoneyPayout('mobile_money')).toBe(true);
    });

    it('treats bank transfers as not mobile money', () => {
      expect(isMobileMoneyPayout('bank_transfer')).toBe(false);
    });

    // Mirrors the backend fallback so legacy rows without a method are not
    // treated as mobile money by the UI while the service treats them as bank.
    it('treats a missing method as a bank transfer', () => {
      expect(isMobileMoneyPayout(null)).toBe(false);
      expect(isMobileMoneyPayout(undefined)).toBe(false);
      expect(isMobileMoneyPayout('')).toBe(false);
    });
  });

  describe('labels', () => {
    it('labels each method', () => {
      expect(payoutMethodLabel('mobile_money')).toBe('Mobile Money');
      expect(payoutMethodLabel('bank_transfer')).toBe('Bank Transfer');
      expect(payoutMethodLabel(null)).toBe('Bank Transfer');
    });

    it('asks for a Transaction ID on mobile money payouts', () => {
      expect(payoutReferenceLabel('mobile_money')).toBe('Transaction ID');
      expect(payoutReferenceField('mobile_money')).toBe('transactionId');
    });

    it('asks for a Bank Reference Number on bank payouts', () => {
      expect(payoutReferenceLabel('bank_transfer')).toBe('Bank Reference Number');
      expect(payoutReferenceField('bank_transfer')).toBe('bankReference');
      expect(payoutReferenceField(null)).toBe('bankReference');
    });

    it('gives method-appropriate placeholders', () => {
      expect(payoutReferencePlaceholder('mobile_money')).toMatch(/TELB/);
      expect(payoutReferencePlaceholder('bank_transfer')).toMatch(/CBE/);
    });
  });

  describe('payoutReference', () => {
    it('returns the transaction ID for mobile money payouts', () => {
      expect(
        payoutReference({ method: 'mobile_money', transactionId: 'TELB-1', bankReference: 'CBE-1' }),
      ).toBe('TELB-1');
    });

    it('returns the bank reference for bank payouts', () => {
      expect(
        payoutReference({ method: 'bank_transfer', transactionId: 'TELB-1', bankReference: 'CBE-1' }),
      ).toBe('CBE-1');
    });

    it('falls back to the other field so a reference is never hidden', () => {
      expect(payoutReference({ method: 'mobile_money', bankReference: 'CBE-1' })).toBe('CBE-1');
      expect(payoutReference({ method: 'bank_transfer', transactionId: 'TELB-1' })).toBe('TELB-1');
    });

    it('returns an empty string when nothing was recorded', () => {
      expect(payoutReference({ method: 'bank_transfer' })).toBe('');
      expect(payoutReference({ method: 'mobile_money' })).toBe('');
    });
  });

  describe('payoutAccountSummary', () => {
    // The defect this replaces: mobile money payouts rendered as "CBE Account".
    it('shows the phone number for mobile money payouts', () => {
      const summary = payoutAccountSummary({
        method: 'mobile_money',
        phone: '0911223344',
        accountHolder: 'Abebe Bekele',
      });
      expect(summary.primary).toBe('0911223344');
      expect(summary.secondary).toBe('Abebe Bekele');
    });

    it('shows bank name and account number for bank payouts', () => {
      const summary = payoutAccountSummary({
        method: 'bank_transfer',
        bankName: 'CBE',
        accountNumber: '1000123456789',
        accountHolder: 'Abebe Bekele',
      });
      expect(summary.primary).toBe('CBE · 1000123456789');
      expect(summary.secondary).toBe('Abebe Bekele');
    });

    it('uses the legacy bankDetails string when structured fields are absent', () => {
      const summary = payoutAccountSummary({
        method: 'bank_transfer',
        bankDetails: 'CBE 1000123456789',
      });
      expect(summary.primary).toBe('CBE 1000123456789');
      expect(summary.secondary).toBe('');
    });

    it('never invents a bank name when the record is sparse', () => {
      const summary = payoutAccountSummary({ method: 'bank_transfer' });
      expect(summary.primary).toBe('No account details');
      expect(summary.primary).not.toMatch(/CBE/);
    });

    it('never invents a phone number for a mobile payout', () => {
      const summary = payoutAccountSummary({ method: 'mobile_money' });
      expect(summary.primary).toBe('No phone number');
      expect(summary.primary).not.toMatch(/CBE/);
    });

    it('falls back to bankDetails for mobile payouts with no phone', () => {
      const summary = payoutAccountSummary({
        method: 'mobile_money',
        bankDetails: '0911999888',
      });
      expect(summary.primary).toBe('0911999888');
    });
  });
});