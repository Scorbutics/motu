// THE APP'S SCREENS. Rooftop Inspect is the app itself, running in the renderer as on a fresh install:
// its SitesActivity list, InspectionActivity with its Fragments, and everything it hands to the phone
// (the share sheet, the camera, permission requests, notifications) answered by the lagoon's device.
// Nothing about the Activities, their order or their results is declared here: the renderer reads them
// from the app's manifest and the Intents it builds.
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
