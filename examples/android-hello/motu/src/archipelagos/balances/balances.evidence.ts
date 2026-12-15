// The balances region's FLOWS. Everything is host-fed: BalancesActivity records a payment marked paid
// and reads the group again, so a flow provides the expenses the host would then hold, and asserts
// what BOTH islands make of them.
import type { RegionScenario } from '@motujs/runtime/mock';
import { expenses } from '../../shared/sample';

export const scenarios: RegionScenario[] = [
  {
    name: 'the plan settles the sample weekend',
    steps: [{ expectRender: { balances: 'Ana is owed €212.06', plan: 'Dev pays Ana €96.68' } }],
  },
  {
    name: 'a recorded repayment evens the one who paid',
    steps: [
      {
        provide: { expenses: [...expenses, { id: 'r1', title: 'Repayment', cents: 9668, paidBy: 'dev', shares: ['ana'], day: '2026-05-04', kind: 'REPAYMENT' }] },
        expectRender: { balances: 'Dev is even', plan: 'Ben pays Ana €92.29' },
      },
    ],
  },
  {
    name: 'you are marked among the balances',
    steps: [{ provide: { me: 'ben' }, expectRender: { balances: 'Ben (you) owes €92.29' } }],
  },
  {
    name: 'one expense, one payer to pay back',
    steps: [{ provide: { expenses: expenses.slice(0, 1) }, expectRender: { balances: 'Ana is owed €270.00', plan: 'Ben pays Ana €90.00' } }],
  },
];
