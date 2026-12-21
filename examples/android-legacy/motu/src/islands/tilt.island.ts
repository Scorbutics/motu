import { nativeElement } from '@motujs/native-islands';

// The app's own Fragment, unchanged: TiltFragment.newInstance(int expected) and setAngle(float), in
// examples/android-legacy/app/src/main/java/com/example/inspect/TiltFragment.java. Its gauge is TiltGaugeView.
export const element = nativeElement({
  tag: 'x-tilt',
  platform: 'android',
  target: 'com.example.inspect.TiltFragment',
  contract: {
    input: ['expected', 'angle'],
    output: {},
  },
});
