import { nativeElement } from '@motujs/native-islands';

// Wiggles' App, as the system starts it: its WindowGroup shows ContentView, a NavigationView whose list
// of dogs each pushes its details. The whole app, on the whole screen, safe areas included.
// swift/linux-renderer/examples/ios-samples/upstream-wiggles/Wiggles-iOS/Wiggles_iOSApp.swift
export const element = nativeElement({
  tag: 'x-wiggles-app',
  platform: 'ios',
  target: 'Wiggles.Wiggles_iOSApp',
  contract: { input: [], output: {} },
});
