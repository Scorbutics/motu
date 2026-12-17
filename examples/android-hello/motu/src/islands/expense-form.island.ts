import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: ExpenseForm(members: List<Member> = …, draft: Draft = Draft(), onDraft: (Draft) -> Unit, onSave: () -> Unit)
// in examples/android-hello/app/src/main/kotlin/dev/example/hello/ExpenseForm.kt.
export const element = nativeElement({
  tag: 'x-expense-form',
  platform: 'android',
  target: 'dev.example.hello.ExpenseFormKt.ExpenseForm',
  contract: {
    // Every input is a Kotlin parameter with a default of its own, so the island renders from defaults alone.
    input: ['members', 'draft'],
    output: { onDraft: 'draft', onSave: 'save' },
  },
});
