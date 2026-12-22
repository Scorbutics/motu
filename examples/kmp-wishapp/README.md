# kmp-wishapp — a Kotlin Multiplatform app, on motu

| | |
|---|---|
| App | WishApp, a wish list for Android and iOS |
| Repository | https://github.com/VitaliyBelyaev/WishApp |
| Pinned commit | `c0ca274f35a353330ad5d7b7b4683728be0a654a` |
| Licence | Apache-2.0 (`LICENSE` at the pinned commit) |

Nothing of the app is stored here: `upstream.sh` fetches it at the pin into `./upstream` and adds the
lines that apply `motu.gradle` to `app/build.gradle.kts` (tests only). A lagoon published from this
example does carry the app's compiled code, under the licence above.

Why this one: it is a shipped app, not a sample. A `:shared` KMP module (entities, repositories,
SQLDelight) feeds a Compose app (Hilt, Navigation 3, DataStore, Firebase, Coil 3) and a SwiftUI one in
`iosApp`, so the same shared types can be rendered on both sides.

## Running it

```sh
examples/kmp-wishapp/upstream.sh
pnpm install
cd examples/kmp-wishapp/motu
motu lagoon serve --watch          # ANDROID_HOME set; the renderer starts with it
```

Then `/?screen=app` is the app itself on its first launch, and `/?region=wishes`, `/?region=wish`,
`/?region=classic-list` its parts.

Published, running in the viewer's own browser (about 126 MB on a first visit):
<https://motu.bulgarelli.dev/Scorbutics/motu/latest/kmp-wishapp>. To publish it again, take the snapshot as
`packages/android-browser/wjasm/README.md` says, with the tour recorded here (`robo/warm-wishapp.nrp`) and
`APP=<…>/upstream`, `MOTU_APP_ROOT=<…>/upstream`, `MOTU_HOME=<…>/motu/android`. WjASM must have `snap/web/pipes.js`:
the app holds a pipe open.

## What is declared

Ten islands, each the app's own composable, unchanged, in three regions:

| Region | Islands | |
|---|---|---|
| `wishes` | card, row, dock | the new look's list |
| `wish` | labels, link, actions | the new look's page of one wish |
| `classic-list` | wish, labels, sort order, bar | the look it replaces, still in the app |

The seeds (`motu/src/shared`) are the app's own demo wishes (`DemoData.kt`), typed after `:shared`.

**The arrangement of each region is motu's** (`motu/android/app/Roots.kt`), not a screen of the app: the
app's screens take a ViewModel and open their menus as modal sheets, and this example does not rewrite
them. So `wishes` shows one wish both as a card and as a row, where the app draws one or the other, and
`classic-list` shows its two menus in the page, where the app opens them over it; the sort menu is below
the fold. `/?screen=app` is where to see the app's real screens.

## What does not hold

- `motu integrate check` is red (`composed`) for the three regions, for the reason above: no Activity
  composes them.
- `classic-list` fails `null-island` on `sort`: the app shows the chosen order by colour only, with
  nothing in its semantics (what TalkBack reads), so no assertion can tell one order from another.

## iOS: not done

`iosApp` was read, not ported. Its SwiftUI views import the Kotlin framework `shared` (23 of 62 files),
which Kotlin builds for Apple targets only, while motu's iOS renderer is OpenSwiftUI on Linux. It needs:

1. a Linux Swift module named `shared` giving the views the types they read (`WishEntity`, `TagEntity`,
   …): a small hand-written one, or a `linuxX64` target added to the app's shared module with a C bridge;
2. the pure views first (`WishItemView`, `TagItemView`, `MainContentView`), laid out like
   `examples/ios-scrumdinger` (`Package.swift`, `Islands/`, `motu/ios`, `motu/linux/excluded.json`);
3. what uses UIKit, WebKit, StoreKit, MessageUI or SwiftUIIntrospect named in `excluded.json`.
