import { nativeElement } from '@motujs/native-islands';

// Go Cycling's App, as its own screenshot tests start it: with two years of sample rides of its own making, whose
// history, charts and records it shows. The whole app, on the whole screen, safe areas included.
// Laid out by swift/linux-renderer/oracle/apps/launch.mjs from AnthonyH93/GoCycling (../../apps.sh).
export const element = nativeElement({
  tag: 'x-go-cycling-app',
  platform: 'ios',
  target: 'GoCycling.App',
  contract: { input: [], output: {} },
});
