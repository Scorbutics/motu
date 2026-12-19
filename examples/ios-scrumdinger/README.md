# ios-scrumdinger — a held-out real app

A HELD-OUT example of the iOS oracle (oracle/coverage/held-out.json): a real app no engine fix may be
made by looking at. The implementation side never reads its sources, its oracle frames or its diffs.

| | |
|---|---|
| App | Scrumdinger, a modular rebuild — daily stand-up meetings: a list, details, an editor, a timer |
| Repository | https://github.com/Sedlacek-Solutions/Scrumdinger |
| Pinned commit | `d575833721b0428ab407ceef10a7d43cffb7ad9f` (2025-05-17) |
| Licence | MIT (`LICENSE` at the pinned commit) |
| Selected | 2026-12-19 |

Nothing of the app is stored here: `upstream.sh` fetches it at the pin into `upstream/` (not committed),
and the lagoon hosts (`motu/ios`, `motu/linux`) build its own sources from there, unchanged. What is
here is motu's: the islands, their evidence, the hosts, and thin wrappers that construct the app's views
from the app's own data (MIT, like the rest of this repository).

## Why this app

Chosen against these criteria:

- a real, open-source iOS app written in SwiftUI, public on GitHub, under a permissive licence (MIT):
  an independent rewrite of the classic stand-up timer app as local Swift packages, with unit and UI
  tests;
- small to medium: about 3,100 lines of app Swift (about 4,400 with its tests);
- renders without a backend: no network, login, CloudKit or Core Data; its data is local (a JSON file),
  and speech and audio sit behind services with mock implementations in the app;
- no third-party package dependencies (only its own local packages);
- not one of the 30 apps the usage weights are mined from (oracle/coverage/apps.txt), nor
  OpenSwiftUI-Samples;
- different in kind from the other held-out apps (a shared-expenses app, and a game): LIST/DETAIL with
  FORMS — cards in a list, sectioned detail lists, an editor with a text field, a slider and a picker,
  and custom drawing (the meeting timer's speaker arcs);
- many of its views take plain values (a scrum, its attendees, its history, a theme), so islands can
  seed them.

## The Linux host

`motu/linux` builds the app's modules against OpenSwiftUI (in Swift 5 mode, the app's packages are Swift 6
on iOS), less what does not compile there (`motu/linux/excluded.json`, found by
`node oracle/coverage/prune-linux.mjs ios-scrumdinger --fresh`, never by editing the app or the engine):
AVFoundation, Speech, Observation through SwiftUI, ListFormatter and the asset-catalog colours, with what
depends on them. On 2026-12-19, 9 of the 13 islands and the meeting region's root are left out of the Linux
registry: on Linux they fail stage 1, as they should. iOS builds and mounts everything.

## The meeting region

`motu/src/archipelagos/meeting` is MeetingScreen's coupling: the footer's skip moves the speaker the timer
shows. Its root and host (`Islands/MeetingRegion.swift`) are motu's, because MeetingScreen takes no views. Its
flows tap the app's own skip button, so the oracle records a frame per tap.
