// SURVEY of the add-expense screen (AddExpenseActivity, examples/android-hello/app/src/main/kotlin/dev/example/hello/AddExpenseActivity.kt):
//
//   region     the whole screen: AddExpenseActivity's content — AddExpenseScreen, two places.       stated (the app)
//   form       ExpenseForm — SHOWS the draft and ACTS (type, pick the payer, who shares, Save).     stated
//   preview    SplitPreview — SHOWS what the draft will mean, or what is still missing.            stated
//   host       AddExpenseScreen — theme, bar, scrolling — only ARRANGES: the region's ROOT.         stated
//   members    HOST-FED: from LedgerStore.                                                         stated
//   draft      OWNED by form: AddExpenseActivity's `onDraft = { draft = it }` is the only writer;    stated
//              preview reads it. Starts paid by "me" (none on a first launch), split between everyone.
//   save       an output with no key: AddExpenseActivity stores the expense and answers MainActivity  stated
//              with its title (`setResult` + `finish`). That is the APP's; nothing here re-declares it.
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { AddExpenseRegion, ProducedAddExpenseKeys } from './add-expense.region';

export const addExpenseArchipelago = archipelago<AddExpenseRegion, ElementTypes, ProducedAddExpenseKeys>()(
  {
    id: 'add-expense',
    // AddExpenseScreen(form, preview: @Composable () -> Unit), in .../AddExpenseScreen.kt.
    root: nativeRoot({ platform: 'android', target: 'dev.example.hello.AddExpenseScreenKt.AddExpenseScreen' }),
    slots: { form: 'form', preview: 'preview' },
    islands: [
      { slot: 'form', element: 'x-expense-form', bind: ['members', 'draft'], writes: { draft: 'draft' } },
      { slot: 'preview', element: 'x-split-preview', bind: ['members', 'draft'] },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
