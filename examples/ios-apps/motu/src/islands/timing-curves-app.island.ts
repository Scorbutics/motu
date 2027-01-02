import { nativeElement } from '@motujs/native-islands';

// TimingCurves' App, as the system starts it: its TimingCurveView (private to the app, reached only through the app). The whole app, on the whole screen, safe areas included.
// swift/linux-renderer/examples/ios-samples/upstream/Samples/TimingCurves/Sources/TimingCurves.swift
export const element = nativeElement({
  tag: 'x-timing-curves-app',
  platform: 'ios',
  target: 'TimingCurves.TimingCurves',
  contract: { input: [], output: {} },
});
