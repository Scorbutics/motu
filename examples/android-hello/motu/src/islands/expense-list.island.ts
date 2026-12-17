import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: ExpenseList(members: List<Member> = …, expenses: List<Expense> = …, filter: String? = null)
// in examples/android-hello/app/src/main/kotlin/dev/example/hello/ExpenseList.kt.
export const element = nativeElement({
  tag: 'x-expense-list',
  platform: 'android',
  target: 'dev.example.hello.ExpenseListKt.ExpenseList',
  contract: {
    // Every input is a Kotlin parameter with a default of its own, so the island renders from defaults alone.
    input: ['members', 'expenses', 'filter'],
    output: {},
  },
});
