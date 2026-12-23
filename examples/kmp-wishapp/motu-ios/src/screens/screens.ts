// THE APP'S SCREEN, in the states it is worth opening in. WishApp's iOS app on the phone: its own `App`, its own
// navigation, its shared Kotlin module's database. Nothing about it is declared here but which app starts, and
// with what in its database (../../linux/Sources/WishAppStates makes it).
import { screen, type ScreenConfig } from '@motujs/react';
import { nativeApp } from '@motujs/native-islands';

const app = { platform: 'ios', activity: 'WishApp.WishApp' } as const;

export const SCREENS: ScreenConfig[] = [
  // The app's own sample wishes, labelled as on its author's screenshots.
  screen({ id: 'app', label: 'With wishes', path: '/', layout: nativeApp({ ...app, state: 'sample-wishes' }), slots: {} }),
  // A first launch: nothing wished yet.
  screen({ id: 'fresh-install', label: 'Fresh install', path: '/fresh-install', layout: nativeApp(app), slots: {} }),
];
