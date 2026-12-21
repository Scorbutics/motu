import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: SplitPreview(members: List<Member> = …, draft: Draft = Draft())
// in examples/android-hello/app/src/main/kotlin/dev/example/hello/SplitPreview.kt.
export const element = nativeElement({
  tag: 'x-split-preview',
  platform: 'android',
  target: 'dev.example.hello.SplitPreviewKt.SplitPreview',
  contract: {
    // Every input is a Kotlin parameter with a default of its own, so the island renders from defaults alone.
    input: ['members', 'draft'],
    output: {},
  },
});
