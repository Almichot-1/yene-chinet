import { flattenRow, toCsv, toXlsx } from '../../src/modules/back-office/csv';
import { buildDashboard } from '../../src/modules/back-office/dashboard.service';
import { mergeDispatch } from '../../src/modules/back-office/users.service';

describe('CSV export formatting', () => {
  it('quotes every value and escapes quotes (old format)', () => {
    expect(toCsv([{ id: 1, name: 'Abebe "Abe" K' }])).toBe('"id","name"\n"1","Abebe ""Abe"" K"');
  });
  it('flattens nested objects and formats dates', () => {
    const csv = toCsv([{ id: 'a', user: { fullName: 'Sara' }, createdAt: new Date('2027-01-01T00:00:00Z') }]);
    expect(csv.split('\n')[0]).toBe('"id","user.fullName","createdAt"');
    expect(csv).toContain('"2027-01-01T00:00:00.000Z"');
  });
  it('unions columns across rows and leaves blanks', () => {
    expect(toCsv([{ a: 1 }, { b: 2 }])).toBe('"a","b"\n"1",""\n"","2"');
  });
  it('guards against spreadsheet formula injection', () => {
    expect(toCsv([{ v: '=HYPERLINK("x")' }])).toContain(`"'=HYPERLINK(""x"")"`);
    expect(toCsv([{ v: -5 }])).toBe('"v"\n"-5"');
  });
  it('returns an empty string for no rows', () => expect(toCsv([])).toBe(''));
  it('keeps arrays as JSON', () => expect(flattenRow({ tags: ['a', 'b'] })).toEqual({ tags: ['a', 'b'] }));
  it('builds an XLSX workbook', async () => {
    const buf = await toXlsx([{ a: 1, b: 'x' }], 'users');
    expect(buf.subarray(0, 2).toString()).toBe('PK');
  });
});

describe('dashboard mapping', () => {
  it('maps owner stats into summary and the old overview shape', () => {
    const d = buildDashboard(
      { order: { active: 4 }, supply: { online: 7, total: 20, pendingKyc: 3 }, trip: { active: 2, completed: 9, total: 12 }, payment: { todayRevenueSantim: 500000, totalRevenueSantim: 9000000, totalPlatformFeeSantim: 450000, pendingWithdrawals: 1 } },
      5,
      new Date('2027-01-01T00:00:00Z'),
    );
    expect(d.summary).toEqual({ activeOrders: 4, onlineDrivers: 7, todayRevenueSantim: 500000, openDisputes: 5, currency: 'ETB' });
    expect(d.overview.operations).toEqual({ activeTrips: 2, completedTrips: 9, totalTrips: 12 });
    expect(d.overview.pendingActions).toEqual({ pendingKycCases: 3, pendingWithdrawals: 1, openDisputes: 5 });
    expect(d.sources).toEqual({ order: 'up', supply: 'up', trip: 'up', payment: 'up' });
  });
  it('degrades to zeros when an owner is down', () => {
    const d = buildDashboard({ order: null, supply: null, trip: null, payment: null }, 0);
    expect(d.summary.activeOrders).toBe(0);
    expect(d.sources.payment).toBe('unavailable');
  });
});

describe('dispatch map merge', () => {
  it('adds active-trip drivers missing from the online set as offline', () => {
    const merged = mergeDispatch(
      [{ driverId: 'd1', lat: 9, lng: 38, updatedAt: 't' }],
      [{ id: 't1', driverId: 'd1' }, { id: 't2', driverId: 'd2', lastLocation: { lat: 9.1, lng: 38.1, at: 'u' } }],
    );
    expect(merged).toEqual([
      { driverId: 'd1', lat: 9, lng: 38, heading: null, isOnline: true, activeTripId: 't1', updatedAt: 't' },
      { driverId: 'd2', lat: 9.1, lng: 38.1, heading: null, isOnline: false, activeTripId: 't2', updatedAt: 'u' },
    ]);
  });
});
