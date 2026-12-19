// The balances region's FLOWS. The coupling is `me`: the picker writes it, the balance list marks
// "you". The host feeds the group; a flow provides the expenses the host would hold after a payment
// is marked paid, and asserts what BOTH islands make of them.
import type { RegionScenario } from '@motujs/runtime/mock';
import { expenses } from '../../shared/sample';

export const scenarios: RegionScenario[] = [
  {
    name: 'each slot renders its own island',
    steps: [{ expectRender: { picker: 'Who are you?', balances: 'Ana is owed €212.06', plan: 'Dev pays Ana €96.68' } }],
  },
  {
    name: 'picking who you are marks you among the balances',
    steps: [
      { click: 'Ben', expect: { me: 'ben' }, expectRender: { balances: 'Ben (you) owes €92.29' } },
      { click: 'Nobody', expect: { me: null }, expectRender: { balances: 'Ben owes €92.29' } },
    ],
  },
  {
    name: 'each member of the sample group can be you',
    steps: [
      { click: 'Ana', expect: { me: 'ana' }, expectRender: { balances: 'Ana (you) is owed' } },
      { click: 'Chloé', expect: { me: 'chloe' }, expectRender: { balances: { text: 'Chloé (you)', notText: 'Ana (you)' } } },
      { click: 'Dev', expect: { me: 'dev' }, expectRender: { balances: { text: 'Dev (you)', notText: 'Chloé (you)' } } },
    ],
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
];
