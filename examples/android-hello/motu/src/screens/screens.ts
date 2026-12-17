// THE APP'S SCREENS. Android composes its own screens — its Activities, started by the app's own Intents —
// so a screen here is the app itself, running in the renderer as on a fresh install: MainActivity's
// counter, Settings and History as the app opens them, Back as the system delivers it. Nothing about
// the Activities, their order or their results is declared here; the renderer reads them from the app.
// The regions (counter, settings, history) are the parts it is made of, each still at its own station.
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
