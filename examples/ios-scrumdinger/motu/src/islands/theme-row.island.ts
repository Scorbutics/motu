import { nativeElement } from '@motujs/native-islands';

// The app's ThemeRow(theme: Theme), unchanged: the detail list's theme row, its name on its colour.
// ../upstream/Library/Sources/Scrum/Detail/Subviews/ThemeRow.swift. A theme by its raw value, as
// `scrumTheme` (`theme` is the element's own skin).
// Mounted through motu's wrapper in ../../../Islands/ThemeSwatch.swift: the app's view is main-actor isolated,
// so the registry may not construct it.

export const element = nativeElement({
  tag: 'x-theme-row',
  platform: 'ios',
  target: 'ScrumIslands.ThemeSwatch',
  contract: {
    input: [{ name: 'scrumTheme', default: 'orange' }],
    output: {},
  },
});
