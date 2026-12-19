import { nativeElement } from '@motujs/native';

// The app's ThemeRow(theme: Theme), unchanged: the detail list's theme row, its name on its colour.
// ../upstream/Library/Sources/Scrum/Detail/Subviews/ThemeRow.swift. A theme by its raw value.
export const element = nativeElement({
  tag: 'x-theme-row',
  platform: 'ios',
  target: 'Scrum.ThemeRow',
  contract: {
    input: [{ name: 'theme', default: 'orange' }],
    output: {},
  },
});
