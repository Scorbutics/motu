import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: SettlePlan(members: List<Member> = …, expenses: List<Expense> = …, onSettle: (Transfer) -> Unit, onShare: () -> Unit)
// in examples/android-hello/app/src/main/kotlin/dev/example/hello/SettlePlan.kt.
export const element = nativeElement({
  tag: 'x-settle-plan',
  platform: 'android',
  target: 'dev.example.hello.SettlePlanKt.SettlePlan',
  contract: {
    // Every input is a Kotlin parameter with a default of its own, so the island renders from defaults alone.
    input: ['members', 'expenses'],
    output: { onSettle: 'settle', onShare: 'share' },
  },
});
