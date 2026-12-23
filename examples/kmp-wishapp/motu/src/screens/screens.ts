// THE APP'S SCREENS. The app itself, running in the renderer as on a fresh install: AppActivity, its own
// navigation, its shared module's database. Nothing about it is declared here; the regions (wishes, wish,
// classic-list) are parts it is made of, each still at its own station.
import { screen, type ScreenConfig } from '@motujs/react';
import { nativeApp } from '@motujs/native-islands';

export const SCREENS: ScreenConfig[] = [
  screen({
    id: 'app',
    path: '/',
    layout: nativeApp({ platform: 'android' }),
    slots: {},
  }),
];
