import { nativeElement } from '@motujs/native-islands';

// WishApp's iOS App, as the system starts it: its delegate starts Koin in the shared Kotlin module, its
// WindowGroup shows MainView. The whole app, on the whole screen.
// ../../../upstream/iosApp/WishApp/WishApp.swift
export const element = nativeElement({
  tag: 'x-wish-app',
  platform: 'ios',
  target: 'WishApp.WishApp',
  contract: { input: [], output: {} },
});
