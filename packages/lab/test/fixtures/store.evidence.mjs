const CHARGE = 'POST pay.test/charges';
const settle = { fire: { action: 'settle' } };
const buy = (outcome, times, after) => ({
  enter: { state: 'open' },
  steps: [
    ...(outcome ? [{ fire: { action: 'fail', params: { call: CHARGE, outcome, times } } }] : []),
    { fire: { action: 'order', params: { price: 12 } } },
    { ...settle, expect: after },
  ],
});
export const flows = {
  'an order is charged once': buy(null, 0, { orders: ['paid'], charges: [12] }),
  'a charge refused twice is tried again': buy('503', 2, { orders: ['paid'], charges: [12] }),
  'a reply lost is charged again': buy('reply-lost', 1, { orders: ['paid'], charges: [12, 12] }),
  'refused every time, the order fails': buy('unreachable', 3, { orders: ['failed'], charges: [] }),
  'a process that dies leaves the order interrupted': buy('killed', 1, { orders: ['interrupted'], charges: [] }),
};
