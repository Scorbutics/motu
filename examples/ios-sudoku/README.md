# ios-sudoku — a held-out real app

A HELD-OUT example of the iOS oracle (oracle/coverage/held-out.json): a real app no engine fix may be
made by looking at. The implementation side never reads its sources, its oracle frames or its diffs.

| | |
|---|---|
| App | sudo sudoku — a pure-logic Sudoku for iPhone, published on the App Store |
| Repository | https://github.com/sudosudoku/sudo-sudoku |
| Pinned commit | `3f7a24df2233fe4ee070ce6162e0f22fa9dee687` (2026-11-21) |
| Licence | MIT (`LICENSE` at the pinned commit) |
| Selected | 2026-12-19 |

Nothing of the app is stored here: `upstream.sh` fetches it at the pin into `upstream/` (not committed),
and the lagoon hosts (`motu/ios`, `motu/linux`) build its own sources from there, unchanged. What is
here is motu's: the islands, their evidence, the hosts, and thin wrappers that construct the app's views
from the app's own data (MIT, like the rest of this repository).

## Why this app

Chosen against these criteria:

- a real, open-source iOS app written in SwiftUI, public on GitHub, under a permissive licence (MIT);
- small to medium: about 4,100 lines of app Swift (about 5,900 with its tests);
- renders without a backend: no network, login, CloudKit or Core Data is needed for the screens
  included (its data is generated locally and kept in local storage; Game Center is optional);
- no package dependencies;
- not one of the 30 apps the usage weights are mined from (oracle/coverage/apps.txt), nor
  OpenSwiftUI-Samples;
- different in kind from the other held-out apps (a shared-expenses app, and a list/detail meeting
  app): a GAME — a board drawn from a grid of cells, notes, overlays, a terminal-styled monospaced
  interface and animated text;
- many of its views take plain values (cells, records, difficulties, achievements), so islands can
  seed them.

## The Linux host

`motu/linux` builds the same sources against OpenSwiftUI, less what does not compile there
(`motu/linux/excluded.json`, found by `node oracle/coverage/prune-linux.mjs ios-sudoku --fresh`, never by
editing the app or the engine). Game Center, haptics and UIKit have no Linux counterpart, and the game model
calls them, so on 2026-12-19 8 of the 10 islands and the game region's root are left out of the Linux
registry: on Linux they fail stage 1, as they should. iOS builds and mounts everything.

## The game region

`motu/src/archipelagos/game` is GameView's coupling: the control panel's buttons play on a game, and the
board draws what they leave. Its root and host (`Islands/GameScreen.swift`) are motu's, because GameView
takes no views. Its flow taps the app's own buttons, so the oracle records a frame per tap.
