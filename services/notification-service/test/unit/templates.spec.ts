import { render, pickLanguage } from '../../src/modules/templates/render';
import { ALL_SEED_TEMPLATES, DESIGN_TEMPLATES, legacyTemplates, toMustache } from '../../src/modules/templates/templates.seed';

describe('template rendering', () => {
  it('fills {{placeholders}} and blanks unknown ones', () => {
    expect(render('Code {{code}} for {{ name }}', { code: '123456', name: 'Abebe' })).toBe('Code 123456 for Abebe');
    expect(render('Hi {{missing}}!', {})).toBe('Hi !');
  });
  it('never evaluates code or objects', () => {
    expect(render('{{a}}', { a: { toString: () => 'x' } })).toBe('');
    expect(render('{{constructor}}', {})).toBe('');
  });
  it('picks preference, then requested locale, then en', () => {
    expect(pickLanguage(['en', 'am'], 'am', 'om')).toBe('am');
    expect(pickLanguage(['en', 'am'], null, 'om')).toBe('en');
    expect(pickLanguage(['en', 'om'], undefined, 'om')).toBe('om');
  });
  it('converts old {name} placeholders', () => expect(toMustache('at {time}')).toBe('at {{time}}'));
});

describe('seed', () => {
  it('has every design template key (5.11)', () => {
    const keys = DESIGN_TEMPLATES.map((t) => t.key);
    for (const k of ['otp_code', 'order_created', 'payment_received', 'offer_new', 'driver_assigned', 'trip_started', 'trip_delivered', 'earnings_credited', 'withdrawal_approved', 'kyc_approved', 'kyc_rejected', 'dispute_opened', 'dispute_resolved']) {
      expect(keys).toContain(k);
    }
  });
  it('imports old translated texts in four languages', () => {
    const t = DESIGN_TEMPLATES.find((x) => x.key === 'driver_assigned')!;
    expect(Object.keys(t.texts).sort()).toEqual(['am', 'en', 'om', 'ti']);
    const reminder = legacyTemplates().find((x) => x.key === 'legacy.pickup_reminder_customer')!;
    expect(reminder.texts.en.body).toContain('{{time}}');
  });
  it('OTP and money templates are SMS categories', () => {
    expect(DESIGN_TEMPLATES.find((t) => t.key === 'otp_code')!.category).toBe('OTP');
    expect(DESIGN_TEMPLATES.find((t) => t.key === 'earnings_credited')!.category).toBe('MONEY');
    expect(new Set(ALL_SEED_TEMPLATES().map((t) => t.key)).size).toBe(ALL_SEED_TEMPLATES().length);
  });
});
