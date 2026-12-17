import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: MemberFilter(members: List<Member> = …, selected: String? = null, onSelect: (String?) -> Unit)
// in examples/android-hello/app/src/main/kotlin/dev/example/hello/MemberFilter.kt.
export const element = nativeElement({
  tag: 'x-member-filter',
  platform: 'android',
  target: 'dev.example.hello.MemberFilterKt.MemberFilter',
  contract: {
    // Every input is a Kotlin parameter with a default of its own, so the island renders from defaults alone.
    input: ['members', 'selected'],
    output: { onSelect: 'select' },
  },
});
