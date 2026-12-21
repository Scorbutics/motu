import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: GroupSummary(groupName: String = "", members: List<Member> = …, expenses: List<Expense> = …, me: String? = null)
// in examples/android-hello/app/src/main/kotlin/dev/example/hello/GroupSummary.kt.
export const element = nativeElement({
  tag: 'x-group-summary',
  platform: 'android',
  target: 'dev.example.hello.GroupSummaryKt.GroupSummary',
  contract: {
    // Every input is a Kotlin parameter with a default of its own, so the island renders from defaults alone.
    input: ['groupName', 'members', 'expenses', 'me'],
    output: {},
  },
});
