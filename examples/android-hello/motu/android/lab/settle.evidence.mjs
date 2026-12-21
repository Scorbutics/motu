// Settle's lab evidence. Expected values come from the app's own data — the sample group a first launch
// starts from (res/raw/sample_group.json) — and its own strings (res/values/strings.xml), never from what
// `motu lab try` printed. The balances below are that file's expenses split the app's way (equal shares,
// the odd cents to the first in the list): Ana +212.06, Ben −92.29, Chloé −23.09, Dev −96.68.
// Members are named by their ids in that file (the lab's params are those ids, so the judge's other value
// is another member of the group).
import { readFileSync } from 'node:fs';

const sample = JSON.parse(readFileSync(new URL('../../../app/src/main/res/raw/sample_group.json', import.meta.url), 'utf8'));

export const flows = {
  'a first launch opens the sample group, nobody is me': {
    enter: { state: 'fresh' },
    steps: [{ expect: { screen: 'MainActivity', members: sample.members.map((m) => m.name), expenses: sample.expenses.length, me: null } }],
  },
  'Balances opens from the group, and Back comes back to it': {
    enter: { state: 'fresh', params: { me: 'ben' } },
    steps: [
      { fire: { action: 'tap', params: { text: 'Balances' } }, expect: { screen: 'BalancesActivity', me: 'ben' } },
      { fire: { action: 'back' }, expect: { screen: 'MainActivity' } },
    ],
  },
  'marking Ben paying Ana as done records the repayment': {
    enter: { state: 'fresh' },
    steps: [
      { fire: { action: 'tap', params: { text: 'Balances' } }, expect: { screen: 'BalancesActivity' } },
      {
        fire: { action: 'markPaid', params: { from: 'ben', to: 'ana' } },
        expect: {
          toast: 'Recorded: Ben paid Ana €92.29',
          expenses: sample.expenses.length + 1,
          transfers: [{ from: 'dev', to: 'ana', cents: 9668 }, { from: 'chloe', to: 'ana', cents: 2309 }],
        },
      },
    ],
  },
  // The payer defaults to "me" (AddExpenseActivity's Draft), so the person is Ben; the toast is
  // strings.xml's expense_added ("Added “%s”") over the title typed. Chloé is unticked from the split:
  // her name is on screen twice (a payer chip, a split checkbox), and the checkbox is the one ticked.
  // €12.50 between Ana, Ben and Dev is 4.17 + 4.17 + 4.16 (the odd cents to the first in the list),
  // and Ben, who paid, is owed the rest.
  'an expense typed into the form is added to the group': {
    enter: { state: 'fresh', params: { me: 'ben' } },
    steps: [
      { fire: { action: 'tap', params: { text: 'Add expense' } }, expect: { screen: 'AddExpenseActivity' } },
      { fire: { action: 'type', params: { text: 'Taxi', into: 'What was it for?' } } },
      { fire: { action: 'type', params: { text: '12.50', into: 'Amount (€)' } } },
      { fire: { action: 'tap', params: { text: 'Chloé', checked: 'on' } } },
      {
        fire: { action: 'tap', params: { text: 'Save' } },
        expect: {
          screen: 'MainActivity',
          toast: 'Added “Taxi”',
          expenses: sample.expenses.length + 1,
          balances: { ana: 21206 - 417, ben: -9229 + 1250 - 417, chloe: -2309, dev: -9668 - 416 },
        },
      },
    ],
  },
};
