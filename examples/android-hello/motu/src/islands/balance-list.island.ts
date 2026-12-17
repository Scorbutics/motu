import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: BalanceList(members: List<Member> = …, expenses: List<Expense> = …, me: String? = null)
// in examples/android-hello/app/src/main/kotlin/dev/example/hello/BalanceList.kt.
export const element = nativeElement({
  tag: 'x-balance-list',
  platform: 'android',
  target: 'dev.example.hello.BalanceListKt.BalanceList',
  contract: {
    // Every input is a Kotlin parameter with a default of its own, so the island renders from defaults alone.
    input: ['members', 'expenses', 'me'],
    output: {},
  },
});
