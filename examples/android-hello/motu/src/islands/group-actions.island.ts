import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: GroupActions(onAddExpense: () -> Unit, onBalances: () -> Unit, onPeople: () -> Unit)
// in examples/android-hello/app/src/main/kotlin/dev/example/hello/GroupActions.kt.
export const element = nativeElement({
  tag: 'x-group-actions',
  platform: 'android',
  target: 'dev.example.hello.GroupActionsKt.GroupActions',
  contract: {
    // No inputs: it only leads elsewhere, and where is MainActivity's.
    output: { onAddExpense: 'add-expense', onBalances: 'balances', onPeople: 'people' },
  },
});
