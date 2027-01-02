// THE APP'S SCREEN: Inpenso on the phone, its own `App` on the whole screen. Nothing about it is declared here but
// which one starts. Live, the finger is the person's: taps, drags and swipes reach the app's own gestures.
import { screen, type ScreenConfig } from '@motujs/react';
import { nativeApp } from '@motujs/native-islands';

export const SCREENS: ScreenConfig[] = [
  // Five tabs over six months of a made-up household: home, analytics, transactions, wallets, settings.
  screen({
    id: 'inpenso',
    path: '/',
    layout: nativeApp({ platform: 'ios', activity: 'Inpenso.App' }),
    slots: {},
  }),
];
