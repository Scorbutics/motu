// The add-expense region's FLOWS. The coupling is `draft`: the form writes it as it is filled in,
// the preview shows what it will mean — each part to the cent, or what is still missing.
import type { RegionScenario } from '@motujs/runtime/mock';
import { startDraft } from '../../shared/sample';

export const scenarios: RegionScenario[] = [
  {
    name: 'each slot renders its own island',
    steps: [{ expectRender: { form: 'Split between', preview: 'Pick who paid' } }],
  },
  {
    name: 'filling the form previews the split',
    steps: [
      { click: 'Ben', expect: { draft: { ...startDraft, paidBy: 'ben' } }, expectRender: { preview: 'Enter the amount' } },
      {
        emit: { slot: 'form', event: 'draft', detail: { ...startDraft, title: 'Taxi to the airport', amount: '32.40', paidBy: 'chloe' } },
        expectRender: { preview: 'Ana owes €8.10' },
      },
      {
        emit: { slot: 'form', event: 'draft', detail: { title: 'Sardines', amount: '10', paidBy: 'ana', shares: ['ana', 'ben', 'dev'] } },
        expectRender: { preview: 'Ben owes €3.33' },
      },
    ],
  },
  {
    name: 'an amount that is not money is named',
    steps: [
      {
        emit: { slot: 'form', event: 'draft', detail: { title: 'Taxi', amount: '12.345', paidBy: 'ben', shares: ['ana'] } },
        expectRender: { preview: 'The amount should look like 12.50' },
      },
    ],
  },
];
