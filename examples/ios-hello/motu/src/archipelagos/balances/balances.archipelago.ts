// SURVEY of the balances screen (BalancesHost, examples/ios-hello/Sources/SettleKit/BalancesScreen.swift):
//
//   region     the whole screen: BalancesHost's content — BalancesScreen and its three places.     stated (the app)
//   picker     YouPicker — ACTS (who "you" are): an island.                                         stated
//   balances   BalanceList — SHOWS where each member stands, "you" marked: an island.               stated
//   plan       SettlePlan — SHOWS the payments that settle the group and ACTS (Mark paid, Share).    stated
//   host       BalancesScreen — title, scrolling, the three places — only ARRANGES: the region's ROOT.  stated
//   members, expenses
//              HOST-FED: BalancesHost's group. `settle` is an output with no key: BalancesHost        stated
//              records the repayment, so `expenses` moves — the host's doing, which is why no island
//              `writes` it. `share` opens the system's share sheet.
//   me         OWNED by picker: BalancesHost's `onPick: { me = $0 }` is the only writer; balances      stated
//              reads it. Starts at nil.
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { BalancesRegion, ProducedBalancesKeys } from './balances.region';

export const balancesArchipelago = archipelago<BalancesRegion, ElementTypes, ProducedBalancesKeys>()(
  {
    id: 'balances',
    // BalancesScreen(title, picker, balances, plan), in Sources/SettleKit/BalancesScreen.swift.
    root: nativeRoot({ platform: 'ios', target: 'SettleKit.BalancesScreen' }),
    slots: { picker: 'picker', balances: 'balances', plan: 'plan' },
    islands: [
      { slot: 'picker', element: 'x-you-picker', bind: ['members', 'me'], writes: { pick: 'me' } },
      { slot: 'balances', element: 'x-balance-list', bind: ['members', 'expenses', 'me'] },
      { slot: 'plan', element: 'x-settle-plan', bind: ['members', 'expenses'] },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
