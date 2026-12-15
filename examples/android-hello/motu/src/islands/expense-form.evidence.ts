// Lagoon EVIDENCE for expense-form: the form as AddExpenseActivity opens it (split between everyone,
// nobody picked as payer), and one filled in and ready to save.
import type { Scenario } from '@motujs/runtime/mock';
import { members, startDraft } from '../shared/sample';

export const scenarios: Scenario[] = [
  { name: 'just opened', seed: { members, draft: startDraft } },
  { name: 'ready to save', seed: { members, draft: { ...startDraft, title: 'Taxi to the airport', amount: '32.40', paidBy: 'chloe' } } },
];
