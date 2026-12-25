import { canTransition, assertTransition, decisionPath, missingDocsForCase, overallDriverKyc } from '../../src/modules/kyc/kyc-state.machine';
import { missingTaskDocs, assertTaskComplete, assertTaskTransition } from '../../src/modules/agent/task-rules';

describe('KYC state machine (design 5.5)', () => {
  it('follows SUBMITTED -> UNDER_REVIEW -> APPROVED | REJECTED | INFO_REQUESTED', () => {
    expect(canTransition('SUBMITTED', 'UNDER_REVIEW')).toBe(true);
    for (const d of ['APPROVED', 'REJECTED', 'INFO_REQUESTED']) expect(canTransition('UNDER_REVIEW', d)).toBe(true);
    expect(canTransition('INFO_REQUESTED', 'SUBMITTED')).toBe(true);
    expect(canTransition('SUBMITTED', 'APPROVED')).toBe(false);
  });
  it('never overwrites a final decision', () => {
    expect(() => assertTransition('APPROVED', 'REJECTED')).toThrow(/cannot move/);
    expect(() => decisionPath('REJECTED', 'APPROVED')).toThrow();
    expect(() => decisionPath('APPROVED', 'APPROVED')).toThrow();
  });
  it('a decision on a SUBMITTED case passes through UNDER_REVIEW', () => {
    expect(decisionPath('SUBMITTED', 'APPROVED')).toEqual(['UNDER_REVIEW', 'APPROVED']);
    expect(decisionPath('UNDER_REVIEW', 'INFO_REQUESTED')).toEqual(['INFO_REQUESTED']);
  });
  it('checks required documents per case type', () => {
    expect(missingDocsForCase('DRIVER_IDENTITY', ['DRIVER_LICENSE'])).toEqual(['NATIONAL_ID']);
    expect(missingDocsForCase('VEHICLE_REGISTRATION', ['VEHICLE_OWNERSHIP'])).toEqual([]);
    expect(missingDocsForCase('FLEET_ORG', [])).toEqual([]);
  });
  it('derives the overall driver KYC status', () => {
    const t = (type: string, status: string, ms = 0) => ({ type, status, createdAt: new Date(1000 + ms) });
    expect(overallDriverKyc([])).toBe('NOT_SUBMITTED');
    expect(overallDriverKyc([t('DRIVER_IDENTITY', 'APPROVED'), t('DRIVER_LICENSE', 'APPROVED')])).toBe('APPROVED');
    expect(overallDriverKyc([t('DRIVER_IDENTITY', 'APPROVED'), t('DRIVER_LICENSE', 'UNDER_REVIEW')])).toBe('UNDER_REVIEW');
    expect(overallDriverKyc([t('DRIVER_IDENTITY', 'REJECTED'), t('DRIVER_IDENTITY', 'SUBMITTED', 5)])).toBe('SUBMITTED');
    expect(overallDriverKyc([t('DRIVER_IDENTITY', 'APPROVED'), t('VEHICLE_INSURANCE', 'INFO_REQUESTED')])).toBe('INFO_REQUESTED');
  });
});

describe('onboarding task rules (design 5.5)', () => {
  it('cannot be submitted without identity, licence, vehicle registration and insurance', () => {
    expect(missingTaskDocs([])).toEqual(['driver identity document', 'licence', 'vehicle registration', 'insurance']);
    expect(missingTaskDocs(['NATIONAL_ID', 'DRIVER_LICENSE', 'VEHICLE_OWNERSHIP'])).toEqual(['insurance']);
    expect(() => assertTaskComplete(['NATIONAL_ID', 'DRIVER_LICENSE', 'VEHICLE_REGISTRATION'])).toThrow(/insurance/);
    expect(() => assertTaskComplete(['NATIONAL_ID', 'DRIVER_LICENSE', 'VEHICLE_REGISTRATION', 'VEHICLE_INSURANCE'])).not.toThrow();
  });
  it('enforces task transitions', () => {
    expect(() => assertTaskTransition('ASSIGNED', 'SUBMITTED')).toThrow();
    expect(() => assertTaskTransition('VISITED', 'SUBMITTED')).not.toThrow();
    expect(() => assertTaskTransition('APPROVED', 'SUBMITTED')).toThrow();
  });
});
