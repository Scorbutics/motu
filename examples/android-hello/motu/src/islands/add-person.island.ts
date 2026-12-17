import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: AddPerson(members: List<Member> = …, onAdd: (String) -> Unit)
// in examples/android-hello/app/src/main/kotlin/dev/example/hello/AddPerson.kt.
export const element = nativeElement({
  tag: 'x-add-person',
  platform: 'android',
  target: 'dev.example.hello.AddPersonKt.AddPerson',
  contract: {
    // Every input is a Kotlin parameter with a default of its own, so the island renders from defaults alone.
    input: ['members'],
    output: { onAdd: 'add' },
  },
});
