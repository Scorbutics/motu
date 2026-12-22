// THE APP'S SCREEN. WishApp's iOS app on the phone, as on a fresh install: its own `App`, its own
// navigation, its shared Kotlin module's database. Nothing about it is declared here but which app starts.
import { screen, type ScreenConfig } from '@motujs/react';
import { nativeApp } from '@motujs/native-islands';

export const SCREENS: ScreenConfig[] = [
  screen({
    id: 'app',
    path: '/',
    layout: nativeApp({ platform: 'ios', activity: 'WishApp.WishApp' }),
    slots: {},
  }),
];
