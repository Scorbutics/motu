# kmp-wishapp — a Kotlin Multiplatform app, on motu

| | |
|---|---|
| App | WishApp, a wish list for Android and iOS |
| Repository | https://github.com/VitaliyBelyaev/WishApp |
| Pinned commit | `c0ca274f35a353330ad5d7b7b4683728be0a654a` |
| Licence | Apache-2.0 (`LICENSE` at the pinned commit) |

Nothing of the app is stored here: `upstream.sh` fetches it at the pin into `./upstream` and adds the
lines that apply `motu.gradle` to `app/build.gradle.kts` (tests only) and `motu-kmp.gradle` to
`shared/build.gradle.kts` (nothing unless asked). A lagoon published from this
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

## iOS

`motu-ios` is the app's iOS side, drawn on Linux: **its own SwiftUI (`iosApp`) over its own Kotlin
(`shared`)**, both from `./upstream`. No source of either is copied, rewritten by hand or kept here.

```sh
export ANDROID_HOME=<the Android SDK>       # the app's Gradle build has an Android module
cd examples/kmp-wishapp/motu-ios
motu lagoon serve --watch                   # then /?screen=app
```

On Linux x86_64 with a JDK 17+, Swift 6.3 and `libsqlite3-dev libharfbuzz-dev libfreetype-dev zlib1g-dev
pkg-config`. The engine is the fork's `linux/text`, fetched by the build (`MOTU_OPENSWIFTUI`: a
checkout of it instead).
`linux/run-renderer.sh` says what each step does:

1. **The Kotlin**: `packages/ios-kmp` compiles `commonMain` and `iosMain` with Kotlin/Native and writes the
   Swift module `shared` from them.
2. **The SwiftUI**: `iosApp/WishApp` compiles as it is, less two leftovers that are not in its Xcode project
   either (`linux/excluded.json`). One rewrite is made on the way, by a tool: `@objc` and `#selector`, which
   need Objective-C (`swift/linux-renderer/objc-free.mjs`).
3. **Its Swift packages**: KMP-NativeCoroutines, SwiftUIFlowLayout and SwiftUISnackbar, at the app's own pins,
   unchanged. `linux/Standins` has what cannot be: the Amplitude SDK, DeviceKit, SwiftUIIntrospect, WebKit and
   MessageUI (its README says what each does instead).

`drive.mjs` uses the running app as a person would (writes a wish, goes back, finds it in the list) and
holds the screens to what its Kotlin stored, on Linux or in a browser.

### Published: in the viewer's browser

```sh
MOTU_OPENSWIFTUI=<the fork, linux/wasm> MOTU_INTER=<InterVariable.ttf> PYTHON=<python3 with fonttools> ./publish.sh
```

The same package (`linux/Package.swift`, with `MOTU_WASM=1`) compiled to WebAssembly, and the Kotlin beside it as a module
of its own (`packages/ios-kmp`, "In a browser"): no renderer process. The database is in memory: a reload starts it over.

The lagoon opens on the app **with wishes** (`/?screen=app`: the app's own English sample, written through its own
repository by `linux/Sources/WishAppStates`, labelled as on the author's screenshots) or as a **fresh install**
(`/?screen=fresh-install`). Going from one to the other starts the app again, with nothing of the one before.

### How far this is from an iPhone

- **The Kotlin is compiled for `linuxX64`, not for an iOS target.** The sources are the iOS ones, `iosMain`
  included, but a program built for iOS cannot run on Linux, and linking the real framework takes Apple's
  linker. A module that uses `platform.UIKit` or another Apple framework would not compile this way; this
  app's does not.
- **The app at this commit would not build on a Mac as it is**, as far as its sources tell (not tried): its
  Swift calls `TagEntity(id:title:)` and a `WishEntity` without parameters `shared` has since added, and
  Kotlin's export has no default arguments. `--default-arguments` accepts those calls here.
- iCloud is absent (no backup is ever found), mail cannot be sent, a web page is not shown, nothing is sent
  to the app's analytics.
- Typing goes at the end of a field: no moving the caret, no selection. `@FocusState` does not follow it.
- **Menus do not open.** The wish's "…" button (mark done, delete) is not drawn, and a long press on a link or a
  tag opens nothing. So a wish cannot be marked done or deleted from its page.
- An `if` inside a toolbar group is read once: the list's share button, which waits for the wishes, never
  comes. "Edit" on the list does nothing. After Relaunch with live on, the settings may not open until the
  page is reloaded. Live, the lines between rows are not always drawn.
- A plural (`.stringsdict`) read through `NSLocalizedString` always takes its "other" form.
- The screen behind the settings sheet is black, not the receded main screen.
- A link in a list is blue with no chevron; an iPhone draws it black with one. Markdown in a text shows as written.
- Text is in DejaVu Sans or Inter, not San Francisco. The symbols are Material's, at estimated sizes
  (`symbols/`), not Apple's.
- Relaunching from the page keeps the app's data; a new renderer starts it empty.
