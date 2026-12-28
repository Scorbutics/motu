// THE APPS' SCREENS. Each sample app on the phone, as a person meets it: the app's own `App`, its first
// window on the whole screen, in the same virtual phone the Android apps run in. Nothing about the app
// is declared here but which one starts: the renderer runs the app's own `body` (the island that IS the
// app: src/islands/*-app.island.ts). Live, the finger is the person's: taps, drags and swipes reach the
// app's own gestures.
import { screen, type ScreenConfig } from '@motujs/react';
import { nativeApp } from '@motujs/native-islands';

export const SCREENS: ScreenConfig[] = [
  // A real app's navigation: a list of dogs, each a NavigationLink to its details, and back.
  screen({
    id: 'wiggles',
    path: '/wiggles',
    layout: nativeApp({ platform: 'ios', activity: 'Wiggles.Wiggles_iOSApp' }),
    slots: {},
  }),
  // A music player: its home opens the player over it.
  screen({
    id: 'skailer',
    path: '/skailer',
    layout: nativeApp({ platform: 'ios', activity: 'Skailer.SkailerApp' }),
    slots: {},
  }),
  // A book of expenses: empty, then what is added in its form.
  screen({
    id: 'expenso',
    path: '/expenso',
    layout: nativeApp({ platform: 'ios', activity: 'Expenso_iOS.App' }),
    slots: {},
  }),
  // Four tabs over a store of rides: charts, records, settings.
  screen({
    id: 'go-cycling',
    path: '/go-cycling',
    layout: nativeApp({ platform: 'ios', activity: 'GoCycling.App' }),
    slots: {},
  }),
  screen({
    id: 'game-2048',
    path: '/game-2048',
    layout: nativeApp({ platform: 'ios', activity: 'Game2048.Game' }),
    slots: {},
  }),
  screen({
    id: 'hello-world',
    path: '/hello-world',
    layout: nativeApp({ platform: 'ios', activity: 'HelloWorld.HelloWorld' }),
    slots: {},
  }),
  screen({
    id: 'timing-curves',
    path: '/timing-curves',
    layout: nativeApp({ platform: 'ios', activity: 'TimingCurves.TimingCurves' }),
    slots: {},
  }),
];
