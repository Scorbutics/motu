import { nativeElement } from '@motujs/native-islands';

// The app's own view, unchanged: SettlePlan(members: [Member] = [], expenses: [Expense] = [],
// onSettle: (Transfer) -> Void, onShare: () -> Void) in examples/ios-hello/Sources/SettleKit/SettlePlan.swift.
export const element = nativeElement({
  tag: 'x-settle-plan',
  platform: 'ios',
  target: 'SettleKit.SettlePlan',
  contract: {
    input: ['members', 'expenses'],
    output: { onSettle: 'settle', onShare: 'share' },
  },
});
