import { nativeElement } from '@motujs/native';

// The app's own composable, unchanged: CounterActions(onOpenSettings, onOpenHistory, onShare) in
// examples/android-hello/app/src/main/kotlin/dev/example/hello/CounterActions.kt. It takes no data and
// only asks: where each ask LEADS (another Activity, the share sheet) is the app's, not this island's.
export const element = nativeElement({
  tag: 'x-counter-actions',
  platform: 'android',
  target: 'dev.example.hello.CounterActionsKt.CounterActions',
  contract: {
    input: [],
    output: { onOpenSettings: 'open-settings', onOpenHistory: 'open-history', onShare: 'share' },
  },
});
