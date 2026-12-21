import { nativeElement } from '@motujs/native-islands';

// The app's AddScreen, the sheet the list presents for a new scrum (motu's ScrumIslands.Add,
// ../../Islands/Screens.swift): the same form, empty, with its defaults (five minutes, Seafoam).
export const element = nativeElement({
  tag: 'x-add',
  platform: 'ios',
  target: 'ScrumIslands.Add',
  contract: {
    input: [],
    output: {},
  },
});
