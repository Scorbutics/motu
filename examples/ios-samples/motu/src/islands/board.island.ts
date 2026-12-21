import { nativeElement } from '@motujs/native-islands';

// Game2048's BoardView(board: Board, insertionEdge: Edge), unchanged: the 4 by 4 board and its tiles.
// ../upstream/Samples/Game2048/Sources/Views/BoardView.swift. The seed gives `board` as its rows (what
// Board(rows:) takes, nil for an empty cell) and `insertionEdge` by name: motu/ios/Lagoon/Seeds.swift.
export const element = nativeElement({
  tag: 'x-board',
  platform: 'ios',
  target: 'Game2048.BoardView',
  contract: {
    input: [
      // A board before the first tiles: no default in the view.
      { name: 'board', default: [[null, null, null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null]] },
      // Where a new tile comes from: a game starts having moved up (GameState.lastMoveDirection = .up).
      { name: 'insertionEdge', default: 'bottom' },
    ],
    output: {},
  },
});
