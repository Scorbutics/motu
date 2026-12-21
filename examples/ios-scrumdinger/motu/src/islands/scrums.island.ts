import { nativeElement } from '@motujs/native-islands';

// The app as it starts: ScrumScreen, the scrum list in its NavigationStack, in the environment the app's
// AppScene gives it on a simulator, with `scrums` saved (motu's ScrumIslands.Scrums, ../../Islands/Screens.swift).
// The whole app, on the whole screen.
export const element = nativeElement({
  tag: 'x-scrums',
  platform: 'ios',
  target: 'ScrumIslands.Scrums',
  contract: {
    input: ['scrums'],
    output: {},
  },
});
