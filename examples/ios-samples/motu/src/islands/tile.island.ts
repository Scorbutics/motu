import { nativeElement } from '@motujs/native-islands';

// Game2048's TileView(value: Int), unchanged: one tile, its colour and its number set by its value.
// ../upstream/Samples/Game2048/Sources/Views/TileView.swift.
export const element = nativeElement({
  tag: 'x-tile',
  platform: 'ios',
  target: 'Game2048.TileView',
  contract: {
    // `value` has no default in the view: the smallest tile a game starts with.
    input: [{ name: 'value', default: 2 }],
    output: {},
  },
});
