import { assertTransition } from '../../src/modules/order/order-state.machine';

describe('scheduled emergency fallback (old T-30 min rule)', () => {
  it('lets SYSTEM move a NO_DRIVER order back to SEARCHING', () => {
    expect(() => assertTransition('NO_DRIVER', 'SEARCHING', 'SYSTEM')).not.toThrow();
  });
  it('still forbids SYSTEM from skipping to ASSIGNED', () => {
    expect(() => assertTransition('NO_DRIVER', 'ASSIGNED', 'SYSTEM')).toThrow();
  });
});
