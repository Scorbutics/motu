import { nativeElement } from '@motujs/native-islands';

// HelloWorld's App, as the system starts it: its WindowGroup shows ContentView. The whole app, on the whole screen, safe areas included.
// swift/linux-renderer/examples/ios-samples/upstream/Samples/HelloWorld/Sources/HelloWorld.swift
export const element = nativeElement({
  tag: 'x-hello-world-app',
  platform: 'ios',
  target: 'HelloWorld.HelloWorld',
  contract: { input: [], output: {} },
});
