// SURVEY of the group screen (MainActivity, examples/android-hello/app/src/main/kotlin/dev/example/hello/MainActivity.kt):
//
//   region     the whole screen: MainActivity's content — GroupScreen and its four places.        stated (the app)
//   summary    GroupSummary — SHOWS the group, what was spent, where "me" stands: an island.     stated
//   filter     MemberFilter — ACTS (pick whose expenses to show): an island.                      stated
//   expenses   ExpenseList — SHOWS the expenses, newest first, one person's part when filtered.   stated
//   actions    GroupActions — ACTS (Add expense, Balances, People): an island with outputs only.  stated
//              Where each output leads is the APP's: MainActivity starts AddExpenseActivity for a result,
//              and BalancesActivity / PeopleActivity. motu declares none of it again — the app mode runs them.
//   host       GroupScreen — theme, bar, scrolling — only ARRANGES: the region's ROOT.            stated
//   groupName, members, expenses
//              HOST-FED: MainActivity reads them from LedgerStore (the sample group on a first     stated
//              launch) and again whenever the screen comes back.
//   me         HOST-FED: the member People picked, from LedgerStore (null on a first launch).     stated
//   filter     OWNED by filter: MainActivity's `onSelect = { filter = it }` is the only writer;     stated
//              expenses reads it. Starts at null (everyone).
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { GroupRegion, ProducedGroupKeys } from './group.region';

export const groupArchipelago = archipelago<GroupRegion, ElementTypes, ProducedGroupKeys>()(
  {
    id: 'group',
    // GroupScreen(summary, filter, expenses, actions: @Composable () -> Unit), in .../GroupScreen.kt.
    root: nativeRoot({ platform: 'android', target: 'dev.example.hello.GroupScreenKt.GroupScreen' }),
    slots: { summary: 'summary', filter: 'filter', expenses: 'expenses', actions: 'actions' },
    islands: [
      { slot: 'summary', element: 'x-group-summary', bind: ['groupName', 'members', 'expenses', 'me'] },
      { slot: 'filter', element: 'x-member-filter', bind: ['members', { selected: 'filter' }], writes: { select: 'filter' } },
      { slot: 'expenses', element: 'x-expense-list', bind: ['members', 'expenses', 'filter'] },
      { slot: 'actions', element: 'x-group-actions' },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
