import { nativeElement } from '@motujs/native-islands';

// The app's own composable, unchanged: EngineScreen(scene: String = "quadrants", rate: Int = 60) in
// examples/psdk-engine/app/src/main/kotlin/dev/example/psdk/EngineScreen.kt. PSDK's engine, a Ruby VM and LiteRGSS built
// for arm64, draws on its SurfaceView.
export const element = nativeElement({
  tag: 'x-engine-screen',
  platform: 'android',
  target: 'dev.example.psdk.EngineScreenKt.EngineScreen',
  contract: {
    input: ['scene', 'rate'],
    output: {},
  },
});
