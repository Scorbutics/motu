import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: PeopleList(members: List<Member> = …, me: String? = null, onMe: (String) -> Unit)
// in examples/android-hello/app/src/main/kotlin/dev/example/hello/PeopleList.kt.
export const element = nativeElement({
  tag: 'x-people-list',
  platform: 'android',
  target: 'dev.example.hello.PeopleListKt.PeopleList',
  contract: {
    // Every input is a Kotlin parameter with a default of its own, so the island renders from defaults alone.
    input: ['members', 'me'],
    output: { onMe: 'me' },
  },
});
