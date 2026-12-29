// A FAKE BACKEND, shaped like the payment pipelines where labs earn their keep: an order is charged,
// then mailed, each step a queued request that retries when a third party fails it.
import { createBackendLab } from '../../src/backend.mjs';

export const CHARGE = 'POST pay.test/charges';
export const MAIL = 'POST mail.test/send';
export const CUSTOMER = 'GET pay.test/customers/{id}';
export const declaration = {
  operations: {
    checkout: { calls: [CHARGE, MAIL, CUSTOMER] },
    other: { calls: ['GET unrelated.test/x'] },
  },
};

export function seamStub() {
  const seam = { LEDGER_TAG: '@ledger', sink: () => {}, setLedgerSink(s) { seam.sink = s; } };
  return seam;
}

/** `holds`: calls can be kept waiting, and `fail` can skip some. `idempotent: false` charges again when it did not hear back; `reaches` calls something undeclared. */
export function shop({ idempotent = true, reaches = null, seam = seamStub(), corpus = null, holds = false } = {}) {
  const opened = [];
  function environment({ amount }) {
    const order = { state: 'new', amount };
    const charges = [];
    const mails = [];
    const queue = [];
    const faults = [];
    const undeclared = [];
    const gates = []; // { target, after }
    const waiting = []; // { target, go }
    const emit = (verb, target, extra = {}) => seam.sink({ operation: 'checkout', verb, target, ...extra });

    async function outside(target, declared, effect) {
      const gate = gates.find((g) => g.target.test(target));
      if (gate && gate.after-- <= 0) await new Promise((go) => waiting.push({ target, go }));
      const fault = faults.find((f) => f.left > 0 && f.target.test(target) && !(f.after > 0 && f.after--));
      if (fault) fault.left--;
      emit('call', declared, fault ? { error: String(fault.outcome) } : {});
      if (fault && fault.outcome !== 'reply-lost') throw new Error('failed');
      if (!declared) { undeclared.push(target); throw new Error('nobody answers'); }
      const answer = effect();
      if (fault) throw new Error('reply lost');
      return answer;
    }
    async function checkout() {
      const from = order.state;
      if (from !== 'new' && from !== 'charged') return;
      order.state = 'busy'; // the claim: a duplicate finds nothing to do
      await null;
      try {
        if (reaches) try { await outside(reaches, null); } catch { /* best effort, swallowed */ }
        if (from === 'new') {
          await outside('GET pay.test/customers/42', CUSTOMER, () => ({}));
          if (!idempotent || !charges.length) await outside(CHARGE, CHARGE, () => charges.push(order.amount));
          order.state = 'charged';
        } else {
          await outside(MAIL, MAIL, () => mails.push('receipt'));
          order.state = 'done';
        }
        emit('update', 'orders');
        emit('rpc', 'log_order');
        if (order.state !== 'done') queue.push('checkout');
      } catch { order.state = from; }
    }
    queue.push('checkout');
    const env = {
      order, charges, mails, closed: false,
      queued: async () => queue.map((operation) => ({ operation })),
      async deliver({ copies }) { queue.shift(); await Promise.all(Array.from({ length: copies }, checkout)); },
      fail: (target, outcome, times, after = 0) => faults.push({ target, outcome, left: times, after }),
      hold: (target, after) => gates.push({ target, after }),
      release(times) { if (times === null) gates.length = 0; for (const w of waiting.splice(0, times ?? waiting.length)) w.go(); },
      held: () => waiting.map((w) => w.target),
      unmetFaults: () => faults.filter((f) => f.left > 0).map((f) => String(f.target)),
      undeclared: () => undeclared,
      async tick() { if (!['done', 'busy'].includes(order.state)) queue.push('checkout'); },
      async close() { env.closed = true; },
    };
    opened.push(env);
    return env;
  }
  const backend = createBackendLab({
    product: 'shop', declaration, operations: ['checkout'], jobs: ['retry'], holds, after: holds, seam, corpus, rpcWrites: { log_order: ['order_log'] },
  })
    .state('ordered', { amount: 'int' }, environment)
    .fact('order.state', 'string?', (e) => e.order.state)
    .fact('charges', { optional: { list: 'int' } }, (e) => e.charges)
    .fact('mails', 'int?', (e) => e.mails.length);
  return { backend, opened };
}
