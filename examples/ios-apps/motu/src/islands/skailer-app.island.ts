import { nativeElement } from '@motujs/native-islands';

// Skailer's App, as the system starts it: a music player's home (its covers, its songs), and the player a
// song opens. The whole app, on the whole screen, safe areas included.
// swift/linux-renderer/examples/ios-samples/upstream-skailer/Skailer/SkailerApp.swift
export const element = nativeElement({
  tag: 'x-skailer-app',
  platform: 'ios',
  target: 'Skailer.SkailerApp',
  contract: { input: [], output: {} },
});
