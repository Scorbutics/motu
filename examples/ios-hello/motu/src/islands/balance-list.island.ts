import { nativeElement } from '@motujs/native-islands';

// The app's own view, unchanged: BalanceList(members: [Member] = [], expenses: [Expense] = [], me: String? = nil)
// in examples/ios-hello/Sources/SettleKit/BalanceList.swift.
export const element = nativeElement({
  tag: 'x-balance-list',
  platform: 'ios',
  target: 'SettleKit.BalanceList',
  contract: {
    input: ['members', 'expenses', 'me'],
    output: {},
  },
});
