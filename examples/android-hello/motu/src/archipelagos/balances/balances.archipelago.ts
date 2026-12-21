// SURVEY of the balances screen (BalancesActivity, examples/android-hello/app/src/main/kotlin/dev/example/hello/BalancesActivity.kt):
//
//   region     the whole screen: BalancesActivity's content — BalancesScreen, two places.          stated (the app)
//   balances   BalanceList — SHOWS where each member stands: an island.                            stated
//   plan       SettlePlan — SHOWS the payments that settle the group and ACTS (Mark paid, Share).   stated
//   host       BalancesScreen — theme, bar, scrolling — only ARRANGES: the region's ROOT.           stated
//   members, expenses, me
//              HOST-FED: from LedgerStore. `settle` is an output with no key: BalancesActivity      stated
//              records the repayment and reads the group again, so `expenses` moves — the host's
//              doing, which is why no island `writes` it. `share` opens the system's share sheet.
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { BalancesRegion, ProducedBalancesKeys } from './balances.region';

export const balancesArchipelago = archipelago<BalancesRegion, ElementTypes, ProducedBalancesKeys>()(
  {
    id: 'balances',
    // BalancesScreen(balances, plan: @Composable () -> Unit), in .../BalancesScreen.kt.
    root: nativeRoot({ platform: 'android', target: 'dev.example.hello.BalancesScreenKt.BalancesScreen' }),
    slots: { balances: 'balances', plan: 'plan' },
    islands: [
      { slot: 'balances', element: 'x-balance-list', bind: ['members', 'expenses', 'me'] },
      { slot: 'plan', element: 'x-settle-plan', bind: ['members', 'expenses'] },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
