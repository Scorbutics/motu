# Real apps on Linux: what stops them compiling (2026-12-22)

22 open-source iOS apps type-checked whole on Linux with `oracle/apps/survey.mjs`, against the fork at
`76c0b342` and the Apple stubs. The apps are `oracle/coverage/apps.txt` without five Mac apps and three
held-out ones (`oracle/apps/held-out.json`, picked before anything was compiled).

**2 of 22 compile: Wiggles (already tuned on) and Skailer (never seen before).** 1000 of 1948 files have
no error; 72 could not be checked (the compiler crashed or ran out of time on them).

| App | Clean files | Unchecked | Errors | Missing Apple frameworks | Third-party modules |
| --- | --- | --- | --- | --- | --- |
| sameersyd/Skailer | 14 / 14 | 0 | 0 | 0 | 0 |
| sameersyd/Wiggles-iOS | 13 / 13 | 0 | 0 | 0 | 0 |
| mouredev/Pokemon-SwiftUI | 4 / 5 | 0 | 1 | 0 | 1 |
| bpisano/Weather | 23 / 25 | 0 | 3 | 0 | 0 |
| latelunchapps/github-contributions-ios | 18 / 25 | 0 | 14 | 2 | 2 |
| alfianlosari/CoronaVirusTrackerSwiftUI | 20 / 24 | 0 | 18 | 1 | 0 |
| TheCodeMonks/NYTimes-iOS | 17 / 25 | 0 | 35 | 1 | 3 |
| xiaoyouxinqing/PostDemo | 7 / 16 | 0 | 37 | 0 | 0 |
| tnantoka/edhita | 9 / 20 | 0 | 52 | 3 | 4 |
| sameersyd/Expenso-iOS | 18 / 28 | 0 | 64 | 4 | 1 |
| mikaelacaron/Basic-Car-Maintenance | 16 / 47 | 3 | 110 | 6 | 5 |
| mouredev/Twitimer-iOS | 52 / 68 | 0 | 111 | 2 | 9 |
| pencilresearch/OpenScanner | 8 / 27 | 1 | 183 | 11 | 0 |
| Dimillian/ACHNBrowserUI | 126 / 194 | 32 | 338 | 8 | 6 |
| ResistanceTo/MiniWatts | 10 / 41 | 0 | 420 | 6 | 0 |
| AnthonyH93/GoCycling | 51 / 94 | 2 | 438 | 5 | 1 |
| eggerco/cronica | 219 / 272 | 14 | 461 | 14 | 5 |
| foqos-community/foqos | 109 / 195 | 3 | 534 | 12 | 1 |
| rrroyal/Harbour | 56 / 196 | 8 | 1314 | 8 | 6 |
| leathalman/Jotify | 8 / 60 | 2 | 1394 | 6 | 11 |
| rafsoh/dimeApp | 50 / 124 | 4 | 1572 | 12 | 4 |
| aheze/OpenFind | 152 / 435 | 3 | 2955 | 9 | 3 |

## Causes, by the number of apps they stop

| Cause | Apps | What it is |
| --- | --- | --- |
| UIKit members | 15 | Common ones: `UISceneSession.role` (8), `UIWindow.rootViewController` (6), `UIApplication.open` and `.windows` (6), `UIScreen.bounds` (5). `swift/linux-renderer/stubs/generate.mjs` keeps the members the apps are counted to use, and the count misses many whose receiver's type is inferred. |
| Third-party packages | 15 | 40 or so modules, none in more than 3 apps (Firebase 3; Alamofire, Kingfisher, SwiftSoup 2). |
| Foundation on Linux | at least 7 | `LocalizedStringResource` (7), `NSUserActivity` (6), `NSItemProvider` (5). |
| SwiftUI itself | 7 for the first | `UIApplicationDelegateAdaptor` (7), `fileImporter` (4), `@Previewable` and `onContinueUserActivity` (3), `ColorPicker` (2); then some 40 names in one app each. |
| Apple frameworks with no stub | 7 for the first | WidgetKit 7, Charts 5, WebKit 4; LinkPresentation, MapKit, CoreSpotlight, AuthenticationServices, CryptoKit 3. |
| Objective-C runtime | 6 | `#selector`, mostly for notifications and gesture targets. |

The survey also gives every app two imports our Linux hosts do not: FoundationNetworking (`URLSession`)
and motu's CoreData (`@FetchRequest` in a file importing SwiftUI alone). The hosts need them too.

## After the shared gaps were filled (the same day)

**5 of 22 compile: Wiggles, Skailer, Weather, PostDemo and CoronaVirusTracker** (from 2). 1404 of 1948 files
have no error (from 1000), 21 could not be checked (from 72).
What was added was shared, not per app: all of UIKit and 28 more frameworks as stubs, Foundation's
missing services, os, a keychain in memory, the five SwiftUI features. No app was tuned on.

| App | Clean before | Clean now | Unchecked | Errors before | Errors now | Missing Apple frameworks | Third-party modules |
| --- | --- | --- | --- | --- | --- | --- | --- |
| aheze/OpenFind | 152 | 333 / 435 | 1 | 2955 | 543 | 4 | 3 |
| alfianlosari/CoronaVirusTrackerSwiftUI | 20 | 24 / 24 | 0 | 18 | 0 | 0 | 0 |
| AnthonyH93/GoCycling | 51 | 85 / 94 | 1 | 438 | 38 | 1 | 1 |
| bpisano/Weather | 23 | 25 / 25 | 0 | 3 | 0 | 0 | 0 |
| Dimillian/ACHNBrowserUI | 126 | 152 / 194 | 2 | 338 | 211 | 2 | 6 |
| eggerco/cronica | 219 | 244 / 272 | 8 | 461 | 145 | 4 | 5 |
| foqos-community/foqos | 109 | 120 / 195 | 2 | 534 | 401 | 5 | 1 |
| latelunchapps/github-contributions-ios | 18 | 20 / 25 | 0 | 14 | 9 | 1 | 2 |
| leathalman/Jotify | 8 | 28 / 60 | 0 | 1394 | 264 | 1 | 11 |
| mikaelacaron/Basic-Car-Maintenance | 16 | 26 / 47 | 0 | 110 | 59 | 0 | 5 |
| mouredev/Pokemon-SwiftUI | 4 | 4 / 5 | 0 | 1 | 1 | 0 | 1 |
| mouredev/Twitimer-iOS | 52 | 57 / 68 | 0 | 111 | 35 | 0 | 9 |
| pencilresearch/OpenScanner | 8 | 15 / 27 | 0 | 183 | 65 | 2 | 0 |
| rafsoh/dimeApp | 50 | 78 / 124 | 3 | 1572 | 511 | 3 | 4 |
| ResistanceTo/MiniWatts | 10 | 28 / 41 | 0 | 420 | 165 | 2 | 0 |
| rrroyal/Harbour | 56 | 62 / 196 | 4 | 1314 | 986 | 2 | 6 |
| sameersyd/Expenso-iOS | 18 | 26 / 28 | 0 | 64 | 15 | 1 | 1 |
| sameersyd/Skailer | 14 | 14 / 14 | 0 | 0 | 0 | 0 | 0 |
| sameersyd/Wiggles-iOS | 13 | 13 / 13 | 0 | 0 | 0 | 0 | 0 |
| TheCodeMonks/NYTimes-iOS | 17 | 20 / 25 | 0 | 35 | 10 | 0 | 3 |
| tnantoka/edhita | 9 | 14 / 20 | 0 | 52 | 27 | 1 | 4 |
| xiaoyouxinqing/PostDemo | 7 | 16 / 16 | 0 | 37 | 0 | 0 | 0 |

What stops the rest now:

- **Their own packages.** 15 apps import some that are not there. For Expenso (Lottie and a charts package),
  Pokemon (Alamofire) and Twitimer (Firebase and others) they are nearly all that is left. Building an
  app's packages for Linux is the next step for these, and Firebase and Lottie are not expected to build.
- **AppIntents** (4 apps) and **Charts**: too generic for the generator, which drops their builders and
  the protocols that lean on each other. To be written by hand.
- **Objective-C** in storyboard apps (`@IBOutlet`), KVO, and single names in one app each.

PostDemo compiles alone (3 runs of 3), but one of its files is near the type-checker's time limit and
passed it once beside another build. Compiling is still not working: see the next section.

## The five that compile, launched (the same day)

`oracle/apps/launch.mjs` builds the apps' own sources into one host and opens each on the Linux renderer,
its taps sent as an accessibility press. **All five launch and show their main screen** (three
did at first, two crashed). What was looked at, on an iPhone 16 Pro's window:

| App | Seen working | Seen wrong or missing |
| --- | --- | --- |
| sameersyd/Skailer | Home, its own font, covers, shadows; the player | Nothing found on these two screens |
| sameersyd/Wiggles-iOS | List and detail | Nothing found on these two screens |
| bpisano/Weather | City list, city page, the "add city" sheet | No weather: its data comes from a web service, not answered here |
| xiaoyouxinqing/PostDemo | Feed with photos, emoji and Chinese text | The rows are cut 16 points in at the left. Probably iOS's own look today (an inset list, rows of the screen's width), not checked. Its tabs answer no accessibility press, so they were not tried |
| alfianlosari/CoronaVirusTracker | Four tabs, advice and about pages | The statistics stay at "Loading" (a web service); the map is empty (MapKit is a stub); text scrolls through the tab bar, which has no background |

In every app, what scrolls is cut at the bottom safe area; iOS draws it on under the home indicator. A debug
build opens Weather and the tracker in about a second, Wiggles in 2, Skailer in 7 and PostDemo in 15.

There is no iOS picture of these apps to compare with: "working" is a person's reading of the screen, not a
score.

What was missing was in the engine, not in the apps, and most apps would have met it:

| Fixed | Who needs it, of the 22 |
| --- | --- |
| An iPhone was told it is as wide as an iPad (its size class): sheets came as iPad forms, adaptive screens as iPad layouts | every app that adapts or presents a sheet |
| `NavigationLink(value:)`, `navigationDestination` and a stack's path did nothing | 4 |
| A link in a list was a blue button with no chevron, and a list's background stopped under the bar | 16 use links |
| `listStyle` was read and ignored: every list was inset grouped | 13 |
| Tabs could not be chosen; an image over a text as a tab's item was drawn at full size | not counted |
| SF Symbols: 11 had a drawing; 356 of the 357 the apps use now have a free stand-in | every app |
| The apps' own fonts, emoji, Chinese; shadows of images and text; images that are files of the bundle | not counted |
| `catch let e as NSError` crashes (a Swift 6.3 bug on Linux): rewritten in the mirror | 4 |
| A UIKit view hierarchy (a controller makes its view, subviews are drawn by their frames) | not counted |

**Not measured.** The chevron, plain and grouped lists, the filled symbols of a tab bar, and the stand-in
symbols' sizes follow Apple's documentation and common knowledge of iOS, no capture: the generated `listStyle`
cases put the style on a text. A probe with a real list in each style, and a link in one, would settle them.

## How far to trust it

- Compiling is not working: 5 of the 22 were launched and looked at, two to four screens each.
- Error counts are a lower bound, and one missing type makes many errors. Compare apps by causes.
- An absent module is replaced by an empty one; an app needing one does not compile until it is there.
- `os(iOS)` is read as true, and Swift 6 apps as Swift 5 (concurrency checks are not counted).
- Causes are assigned by name against the public interfaces; a few are wrong (AppIntents' `@Property`
  counts as SwiftUI's).
- The harness was checked with an error planted in Wiggles, which it reports. Its first version stopped
  at each app's first bad import and called the rest clean: those numbers were thrown away.
- The held-out apps' API usage was counted before (weights.json, the stubs' `used`), their code not read.

Run again (about 20 minutes on 4 cores, after `run-renderer.sh` has built the samples host, with the
StoreKit, AppIntents, UniformTypeIdentifiers, UserNotifications, AVFoundation and motu-coredata-codegen
targets): `node oracle/apps/survey.mjs <apps dir> <capture dir> <out.json>`.

## What iOS answered (capture run 51113133664, iPhone)

The probes for what the launched apps had drawn from the documentation alone, iOS against Linux before any
fix. Points, from the lab recording (`ListStyleProbe`, `TabBarProbe`, `ScrollEdgeProbe`, `SymbolSizeProbe`,
`NavigationProbe`).

| | iOS | Linux |
|---|---|---|
| Row's text, plain, grouped and inset | 20 from the edge (link glyph at 21.3) | 16 (17.3) |
| Row's text, inset grouped (with a row wider than the card) | card inset 20, text 40 | card stretched to the edges, the title with it |
| Row with a `.title` label | 44 high, as the others | 56 |
| Disclosure indicator, drawn | 6.7 × 11.3 | 4.3 × 7.7 |
| Row wider than its cell | centred, cut equally at both ends | widens the list |
| Button in plain, inset and sidebar | the label's colour | the accent colour |
| Section footer, plain | drawn as a row; `inset` draws it as its header | small and grey |
| Plain and inset, first separator | above the first row too | between rows |
| Grouped, section's edges | a separator at each | none |
| Between two sections, grouped styles (footer, then no header) | 51.7 | 69 |
| Scroll view at the window's bottom | content goes on under the home indicator | cut 34 above |
| Tab bar | content blurred behind it; clear at the content's end | opaque, never blurred |
| Navigation bar, content scrolled under it | inline title over a blur | large title |
| `defaultScrollAnchor(.bottom)` | starts at the end | ignored |
| Symbols, box at body (96) | | 17 within 1 point both ways; 1.7 wide and 1.8 high off on average |

As guessed: the filled tab symbols, the four ways to write a tab item, the default style being inset grouped,
the headers' cases, the grouped styles' first row.

Not settled: PostDemo's rows cut on the left alone (iOS cuts both ends, in this probe's rows). And
`NavigationProbe` does not show what it was written for: at rest iOS shows its root, not the pushed level.

### After the fixes (the same day)

Every row of the table above now follows iOS, checked against the same recording. Pixels that differ from
iOS's picture: the six lists 0.007 to 0.010 %, the scroll view in a stack 0.002 and 0.003 %, the tab view
0.15 and 0.16 % (its symbols are our own drawings). The bars' blur is fitted to their colours over yellow and
white rows (3 levels of 255 off on average); the bars in dark are not measured.

The five apps, launched again: all open. Wiggles draws on under the home indicator, and the tracker's
text blurs behind its tab bar. PostDemo's rows are still cut on the left alone. None of this moves the
coverage score: its cases hardly show whole screens.

## Ten compile, ten launch (2026-12-23)

**10 of 22 compile, and the same ten launch** (from 5 and 5): Pokemon-SwiftUI, GoCycling,
github-contributions-ios, NYTimes-iOS and OpenScanner joined. The count now heads the fork's `PROGRESS.md`.

What it took, none of it for one app:

- **Third-party packages** are built for Linux with the app (`swift/linux-renderer/apps/packages.mjs`, `units.mjs`), their
  sources adapted by general rules (`sources.mjs`) for spellings only Apple's SDK takes, never keyed on an
  app or a package.
- **AppIntents, Charts, MapKit's `Map`, CoreTransferable, VisionKit** by hand, where a generated stub cannot
  do what the framework's generics ask. Charts draws nothing measured on iOS.
- **The fork**: Markdown and styles in `AttributedString`, asset catalog resources by symbol, overlay and
  background preference values, the navigation-link, wheel and inline pickers, `AsyncImage`. And one engine
  fault under all of it: off Darwin the update lock never said a view was updating, so state read only
  through a binding held as an optional (a `TabView`'s selection, a link's `isActive`) updated nothing.
- **Stubs that answered nothing**: the network monitor and reachability now say the device is online (the knob
  `network.status` turns it off).
- **Stubs' equality**: two equal values of a generated type were unequal, so no comparison with a case was
  ever true (`path.status == .satisfied`).

`launch.mjs shoot` now lets an app play for two seconds before each picture. Before, nothing an app posts to
the main queue had run: that hid the `AsyncImage` crash, and the tracker's and Pokemon's downloaded lists.

**What this does not say.** No iOS picture of these apps exists, so "launches" means drawn without a crash
and read by eye, not compared. Seen and not judged: an alert's text field is flush to the alert's left
edge, PostDemo's rows are cut on the left, a wheel picker is drawn flat.

### The other twelve

1588 of 1969 files have no error (the count now includes each package app's generated file); 40 could not be
checked. Errors include the packages' own.

| App | Clean files | Errors | What stops it |
| --- | --- | --- | --- |
| sameersyd/Expenso-iOS | 29 / 29 | 193 | Its own code is clean; its Charts pod and Lottie are not (CoreText) |
| eggerco/cronica | 267 / 273 | 215 | Mostly its packages: Nuke, Pow (`simd`), Sentry |
| mouredev/Twitimer-iOS | 62 / 69 | 78 | Firebase |
| mikaelacaron/Basic-Car-Maintenance | 10 / 48 | 239 | Firebase; 34 files unchecked without it |
| leathalman/Jotify | 31 / 61 | 207 | Firebase, MessageUI |
| tnantoka/edhita | 16 / 21 | 27 | Google's ads and consent SDKs, AppTrackingTransparency |
| Dimillian/ACHNBrowserUI | 175 / 196 | 260 | RevenueCat, SDWebImage (Objective-C), JavaScriptCore, MediaPlayer |
| ResistanceTo/MiniWatts | 33 / 42 | 82 | Private IOKit, the Objective-C runtime |
| rafsoh/dimeApp | 95 / 125 | 267 | WidgetKit's configurations, WatchConnectivity, Sentry |
| foqos-community/foqos | 138 / 196 | 293 | FamilyControls, ManagedSettings, DeviceActivity, CoreNFC |
| aheze/OpenFind | 360 / 436 | 432 | Realm, storyboard outlets, RealityKit, SceneKit |
| rrroyal/Harbour | 96 / 197 | 671 | Its PortainerKit package and many of its own files |

NYTimes-iOS crashed in two launches of the first few. It publishes a download from a background thread, which iOS warns
about and shows; off Darwin nothing kept that thread out of the view graph. The change now goes through the main
thread.

## Every screen of the ten (2026-12-23)

`oracle/apps/launch.mjs walk` opens an app, presses every control it can reach from a fresh start and an
empty home, and keeps a picture of each new screen, breadth first, for a given time. Over the ten apps, 200
seconds each: **no crash** (two before the fixes: Kingfisher took a nil `cgImage`, and the settings link was no
URL), 54 screens. Long apps were not finished: 92 controls of GoCycling, 16 of the tracker's, 13 of Skailer's
and 4 of PostDemo's were left unpressed.

What the walk found and is now fixed, all generic:

| Seen in | Fault |
| --- | --- |
| GoCycling's alert, which nothing closed | A `@StateObject` read only by a `GeometryReader`'s content (or any view it is handed to unread) never updated the screen |
| PostDemo's empty home | An app opened live drew its first frame for a window of no size; a bar item as wide as the screen widened the page |
| Weather, NYTimes | `EditButton` and `onDelete` did nothing; a hidden `NavigationLink` in a row was not followed |
| GoCycling, NYTimes | `Menu` and menu pickers did not open; `NavigationLink(tag:selection:)` and `actionSheet` did nothing |
| Skailer, Weather | A sheet did not close through `presentationMode`, nor inherit its presenter's environment; the first touch after one was lost |
| Every two-button alert | As tall as the window |
| GoCycling's charts and heatmap | `Path(ellipseIn:)` as a view filled its frame; `UIColor.systemGray5` and 22 other system colours were clear |
| github-contributions' guide | A paged `TabView` did not turn, had no index, and went under the navigation bar |
| GoCycling's charts | A back button ran into the title |

**Still wrong or missing.** Rows are not moved by a drag, nor swiped (`swipeActions`, swipe to delete); a `Map`
draws an empty page; the share sheet, a file import and the Health permission show nothing. Pressing a control
is the accessibility action, not a finger. An alert's text field is flush to its left edge, a wheel is flat.

**Not measured.** No iOS recording shows the open menu, the editing controls, the page index or the system
colours (the grays are the Human Interface Guidelines'): they follow the documentation, and were read by eye.
PostDemo's rows are cut at both sides because its cells are 402 points wide in rows of 370: iOS is expected to
do the same, which was not checked.

## cronica, the eleventh (2026-12-23)

**11 of 22 compile and launch.** eggerco/cronica, a film and series tracker, is the largest so far: 273 files,
its own packages, Nuke, NukeUI, Pow and YouTubePlayerKit, all without an error (215 errors before). Sentry is Objective-C and
C: `oracle/apps/standins/Sentry.swift` answers in its place and reports nothing. That is a stand-in for one
package, not an engine feature.

It opens on its welcome sheet, then its four tabs. 300 seconds of `walk`: 25 screens, no crash (one before the
fixes), 162 controls left unpressed. **Its lists of films are empty here**: they come from The Movie Database,
whose key is not in the repository, so the screens that show a film, a season or a person were compiled and never
seen. What was seen is the settings, the watchlist and its filters, the search page and the error alerts.

| Found by | Fixed, for any app |
| --- | --- |
| compiling | `containerRelativeFrame` (with a count it passes against iOS, capture 50570961671; its two other cases fail layout, where a text left no room is 0 points wide on iOS and a letter's here), `Tab(role:)`, `flipsForRightToLeftLayoutDirection`, `simd`, `DateComponentsFormatter`, KVO publishers, Core Data's history, and single names in a dozen frameworks |
| the walk | A `Label` in a bar with no style stopped the app: it is now its icon, read by its title |
| looking | A menu picker in a list's row had no label: it is now the row. A principal item was drawn over the inline title. A chart's axis said "-0" |

**Not measured**: the picker's row (its value gray when the list chose the style, blue for `.menu`) and the
bar's icon follow the documentation; no recording shows them. cronica also puts a `List` in a `Form`, which is
drawn here as a card in a card; what iOS makes of it is not known.

## Expenso, the twelfth (2026-12-23)

**12 of 22 compile and launch.** sameersyd/Expenso-iOS keeps expenses in Core Data. Its own 29 files were clean
already; its two pods, Charts (danielgindi) and Lottie, draw by hand with Core Graphics and Core Animation, which
nothing here drew. Now they do: the pie chart on its screen is Charts' own code.

| What was missing | What there is now, for any app |
| --- | --- |
| Drawing in a `UIView` | `draw(_:)` and layers record into a `CGContext` of ours, replayed into a SwiftUI `Canvas`: paths, clips, gradients, images, text (Core Text lines, `NSAttributedString`), the graphics state, `UIGraphicsImageRenderer` |
| Auto Layout | Anchors and constraints are propagated (equal, by a constant or a multiplier); no solver: conflicting or unequal constraints are ignored |
| UIKit's presenting | `present(_:animated:)` shows an alert, an action sheet or a controller in a sheet; the app's window has a root controller |
| Typing | A text field, secure field or editor takes text (through its formatter), so an app's forms can be filled and saved; `walk` fills every form it meets |
| `Canvas` | `GraphicsContext` draws text and images off iOS |

19 screens walked, no crash; the other eleven apps were walked again with their forms filled, without one either. An expense typed in is saved, listed and in the chart.

**Still wrong or missing.** Layers are not animated: Lottie shows its first frame. A compact date picker does not
open. `Canvas` ignores shadows. No field shows a caret or a focus. None of this section's drawing
was compared with iOS: no recording has a `UIView` that draws itself.

## dime and Harbour, the thirteenth and the fourteenth (2026-12-23)

**14 of 22 compile and launch.** rafsoh/dimeApp (126 files) keeps expenses in Core Data under a tab bar of its own;
rrroyal/Harbour (249 files) drives a Portainer server. The eight others are not worth what
each would cost, for the reasons in the table above: Firebase (Twitimer, Basic-Car, Jotify), Google's ads (edhita),
Screen Time (foqos), private IOKit (MiniWatts), RevenueCat and JavaScriptCore (ACHNBrowserUI), Realm and
storyboards (OpenFind).

| What was missing | What there is now, for any app |
| --- | --- |
| What an app writes on its scene | `.environment`, `.onChange`, `.modelContainer` on a `WindowGroup` reach what the window shows; they were ignored |
| The scene's delegate | The app delegate is asked for the scene's configuration; the delegate it names is made, connected, and in the environment when it is observable, as documented |
| `onSubmit`, `searchable` | A typed text submits (`onSubmit`, `submitScope`); a stack's search field can be typed in |
| Sheets and menus | A sheet pulled down goes (`interactiveDismissDisabled` keeps it); a menu closes though its action presents something |
| An app's own symbols | A `.symbolset` is drawn from its template |
| `@AppStorage` | A write updates every view that reads the key |
| Images | SVG images of a catalog are drawn (Skia); a colour's light variant is read |
| A field's style | An app's own `TextFieldStyle` draws around the field |
| Names | TipKit (no tip is ever shown), `OSLogStore`, `ShareLink` with a preview, symbol effects, navigation transitions, background tasks, command menus, CloudKit without an account, WatchConnectivity, SQLite3, iOS 26's glass button styles |

`launch.mjs walk` now also swipes each screen down, which is how the screens behind an app's first sheet are reached.

**Still wrong or missing.** Harbour has no server to talk to: its lists are empty, and only its first steps, tabs,
menus, search and settings were seen. A sheet does not follow the finger. A plain label in a menu has no margins.
`ScrollViewReader.scrollTo` and `scrollPosition` do nothing. Text renderers are not called.

## Beside the apps' own iPhone screenshots (2026-12-23)

Most authors publish screenshots taken on an iPhone. They are not oracle recordings (other iOS versions, other data,
often an older version of the app), so nothing is counted from them; looked at beside what Linux draws, they show
what no test case has. Four apps are recorded on iOS instead: the next section.

| App | Beside its screenshots |
| --- | --- |
| Wiggles, Skailer | The same screens, fonts, colours and shadows; a few points apart in places |
| Expenso | The form and the bars are the same; the dashboard and the pie are only compared by eye with other data |
| Weather | The same structure; its screenshots are iOS 13's lists, square and with grey headers. No weather here: it needs a key |
| Pokemon | The same list; its rows were 65 points high where the screenshot (iOS 16) has 82, and are 82 now (below) |
| NYTimes | Bars and titles the same; its articles need a key, so its rows were not compared |
| CoronaVirusTracker | The same table and tabs, other icons; its map is blank here |
| dime | The keypad, the settings, the tab bar and the insights are its newer version of the same screens. Past its first steps (by hand, `shoot`; the walk stops in them), an expense typed in is saved, listed, totalled and charted. Its amounts say US$ where the iPhone's say $ |
| cronica, github-contributions | Marketing pictures, of screens that need the network: not compared |
| GoCycling, OpenScanner, PostDemo, Harbour | No screenshot of a screen in the repository |

Two faults found this way, in all apps, are fixed: **nothing was turned** by `rotationEffect` (and a scaled text kept
its size), and **a square rounded into a circle had eight dents** (a round button, an avatar). No case had
failed for either. No case rounds a square that far; one does turn a text (`View.rotationEffect`), and passed with it
upright: **the pixel stage does not look inside a text's box**, so a text drawn in the wrong place, colour or angle
within it passes. Fixed, that case and `scaleEffect`'s look as their iOS recordings do (capture 50570961671).

The rows' height was asked of iOS (`RowHeightProbe`, capture 51336562188): **the content decides, not the version**.
Content that fits a 44-point row with 4 points around it is centred in one; taller content has 11 points above and
below, as Pokemon's pictures do. The same capture showed three more things, now as iOS has them: no gap over the first
section under a large title, a separator that begins at the row's text and not at the picture before it, and several
texts in a row read one by one. Not measured: content between 34 and 36.67 points high.

An app is in the wrong English: Foundation on Linux answers `Locale.current` with `en_001` whatever the settings, so
an app that writes its own dates and amounts has "23 December" and "US$5" where an American iPhone has "December 23"
and "$5".

## The held-out apps, tried once (2026-12-23)

Picked before any app was compiled, never read nor fixed for; tried at the end, counts only (`survey.mjs …
--held-out`), and left as they came out.

| App | Its own files without an error | Errors | Third-party packages clean | Compiles | Launches |
| --- | --- | --- | --- | --- | --- |
| oblador/hush | 7 / 7 | 0 | none used | yes | yes: 1 screen walked, no crash |
| Dimillian/MovieSwiftUI | 97 / 100 | 5 | 1 / 1 | no | - |
| Dimillian/IceCubesApp | 323 / 379 | 124 | 4 / 15 | no | - |

**1 of 3**, and hush is the smallest app of all. An app never seen before mostly compiles (427 of 486 files), but one
missing thing stops it: a middle-sized app may need a few fixes, a large one with many packages many more.
The apps tuned on stand at 14 of 22, 101 screens walked, no crash.

## Beside iOS recordings of the same apps (2026-12-23)

`oracle/apps/record/` builds an app from its pinned repository on a GitHub Mac, opens the same screens with the same
taps in the iOS 18.5 Simulator, and keeps a picture and the accessibility tree of each (`ios-apps.yml`, on `ios-oracle`).
`compare.mjs` pairs the texts and controls of the same name on both sides and compares where they are. No app's code is
kept here. An app is built unchanged but for what the runner's Xcode refuses (`screens.json` lists it: names from a newer
SDK, a few expressions given their type).

| App | Screens | Paired | Within 1.5 points | What is left |
| --- | --- | --- | --- | --- |
| Wiggles | 2 | 26 | 26 | |
| Skailer | 2 | 22 | 22 | The progress slider is not paired: iOS gives it no name |
| Expenso | 5 | 32 | 30 | A date button 5 points wider, a button's frame 2 lower: the system's own font and symbol, which are open substitutes here. A field's placeholder is read as a text |
| dime | 5 | 66 | 53 | The amount reads US$ where iOS says $ (Linux's locale is not US English), which moves its row; a tip is over the amount, not under it, for want of half a point; labels in the system's font are up to 4 points wider; two buttons named Close are paired crosswise |
| Pokemon | 1 | 19 | 17 | Given 10 seconds for its pictures (`MOTU_APP_PLAY=10`); after 2, only 1 pair is close |
| Weather | 5 | 24 | 16 | Text widths and line heights in the system's font |
| cronica | 6 | 63 | 42 | The same, and stand-in symbols |
| GoCycling | 6 | 86 | 55 | No map is drawn. 17 of the 31 are one page, 2 to 3 points lower for want of the system font's line heights. Its switches are read under other names and not paired |
| NYTimes | 5 | 32 | 20 | Two screens had not finished loading on iOS |
| github-contributions | 5 | 33 | 15 | Text widths, symbols; the keyboard is not drawn |
| Harbour | 5 | 30 | 13 | Paragraphs in the system's font, symbols, no monospaced font |
| OpenScanner | 1 | 12 | 5 | It is set in American Typewriter and Futura, which are not here |
| PostDemo | 2 | 11 | 4 | A tap on a row opens it here and did nothing on iOS: why is not known, so its second screen compares two different ones |
| CoronaVirusTracker | 4 | 106 | 35 | Its UIKit `UISearchBar` is not drawn, so what is under it is higher |

(Wiggles, Skailer and Expenso from run 51371440023, dime from 51396649769; Wiggles and Expenso recorded twice, with the
same result.) dime opened on its log on iOS, without the welcome it shows here at a first launch: why is not known, so
its first five screens are not compared. Before the comparison Wiggles
had every text under its first one lower than on iOS, by up to some tens of points. The first
three showed three faults no case had:
**a font's line gap was added to every line** (Wiggles' font has one of a quarter of its size), **an image's own name was
read with a button's text**, and an action sheet's title alone was too heavy and 11 points too tall. The second also
gained three held-out cases that nobody had looked at.

dime showed three more, also without a case: **`proxy[anchor]` was off by twice the view's origin**, so a highlight or a
tip placed by an anchor was misplaced or out of sight; **an image reset an app's preference** set beside it; and the page
behind a sheet had no background of its own.

What this does not say: pixels are compared by eye only; the screens are the first ones of each app, with little data;
dime's older 3.0 does not compile, for want of `SectionedFetchRequest`; all 14 apps that launch now have
an iOS recording.

The ten later ones (2026-12-24; runs 51463261083, 51474481705 and, for GoCycling, 51479540004) showed some twenty faults that
no case had; the fork's `PROGRESS.md` lists them. Over the 14 apps 353 of 561 pairs (63 %) are within 1.5 points. That
counts only what both sides read aloud under the same name: what one side alone has is not in the 561. The cases of the
corpus pass their layout stage more often than that since both sides draw them in the same open font, which an app does not.

### Text and symbols measured, and the bar (2026-12-24)

What was left in most apps was one thing: iOS's font and symbols are not open, and the open ones have other sizes. Their
sizes are now asked of iOS by public calls (`oracle/metrics/`; ios-metrics runs [51493306308](https://github.com/Scorbutics/motu/actions/runs/51493306308)
and [51504154385](https://github.com/Scorbutics/motu/actions/runs/51504154385)): the open font takes the widths and line heights of iOS's, and 1,450 symbols
have a drawing from an open icon set in the box iOS gives them. Shapes stay those of the open sets. No font file was opened.
The corpus is drawn in the open font on both sides, and takes none of the text measures.

**The bar.** An app passes when: 1. at least 90 % of its paired items are within 4 points of iOS; 2. nothing visible is
missing, its colours are right and its icons recognisable, judged by eye beside iOS's picture; 3. its main task works from
start to finish.

| App | Paired | Within 1.5 before | Within 1.5 now | Within 4 now | Layout |
| --- | --- | --- | --- | --- | --- |
| Pokemon | 19 | 17 | 19 | 19 (100 %) | passes |
| Wiggles | 26 | 26 | 26 | 26 (100 %) | passes |
| Skailer | 22 | 22 | 22 | 22 (100 %) | passes |
| Expenso | 31 | 30 of 32 | 31 | 31 (100 %) | passes |
| Weather | 24 | 16 | 22 | 23 (96 %) | passes |
| GoCycling | 86 | 55 | 82 | 82 (95 %) | passes, but no map is drawn |
| NYTimes | 32 | 20 | 30 | 30 (94 %) | passes |
| dime | 66 | 53 | 59 | 61 (92 %) | passes |
| OpenScanner | 12 | 5 | 7 | 11 (92 %) | passes; its two fonts are not here |
| cronica | 63 | 42 | 56 | 57 (90 %) | passes |
| Harbour | 30 | 13 | 19 | 27 (90 %) | passes, just |
| github-contributions | 33 | 15 | 25 | 25 (76 %) | fails: the keyboard, which pushes an alert up on iOS, is not there |
| PostDemo | 11 | 4 | 4 | 8 (73 %) | fails: two different screens are compared after its tap |
| CoronaVirusTracker | 106 | 35 | 58 | 70 (66 %) | fails: `UISearchBar` is not drawn, so the rest is 46 points higher |
| All | 561 | 353 (63 %) | 460 (82 %) | 492 (88 %) | 11 of 14 |

Only the first condition is counted here. The second was looked at on some screens of each kind, not on all, and the third
was not checked beside iOS. These are also the apps the engine was tuned on: what an unseen app does is not known from them.
Seen and left: symbols of two tones are drawn in one, some stand-ins differ in detail (a struck-through globe, a wifi
sign's warning), Harbour's title breaks at another word.

### Search, a map, hidden links and the keyboard (2026-12-24)

What iOS does was asked with an app of this repository's own (`oracle/apps/record/Questions`; ios-apps runs
[51536768696](https://github.com/Scorbutics/motu/actions/runs/51536768696) and
[51548095438](https://github.com/Scorbutics/motu/actions/runs/51548095438)): thirteen pages, a finger and the keyboard on each.

- **Search.** `UISearchBar` is drawn and typed in, and so is `.searchable`: its field takes the title's place, with Cancel.
- **Map.** Land and sea from Natural Earth's public-domain outlines, where iOS's map has them. Lakes, relief, borders and
  names are not drawn: it is a stand-in, not Apple's map.
- **Hidden links.** A row does not open a link that is `.hidden()`, and opens one of no opacity. PostDemo's rows have the
  first, so its tap changes nothing on either side.
- **Keyboard.** iOS's, 336 points tall (291 for a number pad, 44 more with a toolbar on it): it pushes up what it would cover,
  a scroll view brings the field to it, an alert's field has it at once, focus moves it. It suggests no words. The iPad's is
  not measured.
- `.roundedBorder` fields have their border.

| App | Paired | Within 1.5 before | Within 1.5 now | Within 4 now | Layout |
| --- | --- | --- | --- | --- | --- |
| CoronaVirusTracker | 107 | 58 of 106 | 107 | 107 (100 %) | passes |
| PostDemo | 30 | 4 of 11 | 22 | 30 (100 %) | passes |
| Harbour | 30 | 19 | 25 | 28 (93 %) | passes |
| github-contributions | 33 | 25 | 29 | 29 (88 %) | passes by hand: see below |
| All | 581 | 460 of 561 (82 %) | 537 (92 %) | 556 (96 %) | 14 of 14 |

The other ten are as above. github-contributions' four misses are two buttons with one name, "Add", on two screens, which the
comparison pairs crosswise; read by hand they are 0.7 points from iOS's.

Seen and left: half sheets (`presentationDetents`) are drawn whole; `ScrollViewReader` does not scroll; observers of the
keyboard that are written with a selector are not called; `plus.square.fill` has sharper corners.

## Ten unseen apps, scored before anything is fixed (chosen 2026-12-24)

**Written before any of them was run, on iOS or on Linux.** The other apps were tuned on, so they do not say what the next one does.

- **From** GitHub's search `topic:ios-app topic:swiftui language:Swift stars:>=50 archived:false`: 67 repositories, 29 with a
  licence and not in `oracle/coverage/apps.txt` nor held out.
- **In the order of the SHA-256 of their names**, so that nobody picks. Passed over, and only for this: what is no iPhone app drawn by
  SwiftUI (libraries, code samples, Mac apps, tools for agents, mostly UIKit); what cannot run on the pinned iOS 18.5 (Gem and
  Blear ask for iOS 26) or without a key of its author's (ARInventorySwiftUI); emulators, app stores and clients that go around a
  service's own app.
- **The first ten left**: HackerNews, Kedi, SwiftUI-TrelloClone, CFPanel, azooKey, EasyCrypto, GistHub, uray, pwnagotchi.app,
  PetNote-oss. RLLM, the eleventh, stands in only for one that iOS's side cannot build or run.
- **Their screens** (`screens.json`, `"unseen": 1`) were chosen from their sources.
- **The bar is the one above.** An app that does not compile or start on Linux fails, and counts among the ten.

**The score, with nothing fixed: 1 of 10 passes.** iOS: ios-apps run [51580899899](https://github.com/Scorbutics/motu/actions/runs/51580899899).

| App | On Linux | Errors: its own | Its packages' | Verdict |
| --- | --- | --- | --- | --- |
| uray | runs | 0 | - | **passes**: 73 of 73 pairs within 4 points, 66 within 1.5; both screens alike by eye |
| HackerNews | runs | 0 | - | **not known**: blank on both sides. It shows nothing when one of ten stories has no link |
| pwnagotchi.app | does not compile | 1 | - | fails |
| EasyCrypto | does not compile | 5 | - | fails |
| SwiftUI-TrelloClone | does not compile | 7 | 0 | fails |
| PetNote-oss | does not compile | 17 | 138 (Alamofire, Mantis) | fails |
| CFPanel | does not compile | 21 | - | fails |
| GistHub | does not compile | 32 | Runestone and others | fails |
| Kedi | does not compile | 40 | RevenueCat, Alamofire, OneSignal | fails |
| azooKey | does not compile | 93 | its converter, swift-collections | fails |

Compiling is what stops them, not drawing. CFPanel, PetNote-oss, GistHub and azooKey are asked of iOS again: Xcode, the workspace and
the button's language were wrong on our side.

`compare.mjs` now pairs things that say the same by the nearest, not by the order they are read in: uray's 73 pairs were 60 within 4 points,
its two "Attenir Oil" crossed. With it the fourteen apps above are 564 of 581 within 4 points, 545 within 1.5, and only
github-contributions (33 of 33) changes side.

### Four of them and RLLM, once fixed (2026-12-25)

They needed what other apps need too: maps with pins and lines, drag and drop, document groups and exporters, disclosure groups, low
sheets, materials, Alamofire. Beside the same recordings (within 4 points, at 402 by 874):

| App | Pairs within 4 points | By eye |
| --- | --- | --- |
| pwnagotchi.app | 32 of 33, six screens | alike; its face, a line of rare signs, is drawn in another font at another size |
| EasyCrypto | 43 of 44, two screens | alike; iOS leaves out "Back" beside the chevron, ours writes it |
| CFPanel | 36 of 36, three screens | alike |
| RLLM | 46 of 46, four screens | alike |
| SwiftUI-TrelloClone | 13 of 14, three of its screens | alike; iOS 18 shows no cards in this version of the app either |

All five were also walked through but EasyCrypto, whose price server refuses after a few runs. One crash, the app's own: pwnagotchi
unwraps a user name nobody has set. **PetNote-oss** compiles and launches too, but its content server cannot be reached from the machine that
draws it here, so it is not compared, and not counted. azooKey, Kedi and GistHub are left for later.

These five are now tuned on, like the fourteen before them (563 of 579, no crash): they say that the gaps close, not what the next app does.

## Ten more unseen apps (chosen 2026-12-24)

**Written before any of them was run, on iOS or on Linux**, while the first ten's gaps are being closed: do the fixes help an app nobody looked at?

- **From** GitHub's search `topic:swiftui topic:ios language:Swift stars:>=30 archived:false` (the first ten's had only RLLM left): 940
  repositories, 734 with a licence and not in the first search, `oracle/coverage/apps.txt` or held out.
- **In the order of the SHA-256 of their names**, so that nobody picks. Passed over, as before: what is no iPhone app drawn by SwiftUI
  (libraries, samples, course notes, Mac apps, agents' tools, mostly UIKit); what asks for iOS 26 (IcySky, device-hub, Blankie, chums) or
  for a key or a model its repository does not hold (MovieDB, Queryable, LaMa-Eraser) or binaries to fetch (codeapp); emulators, app stores,
  jailbreak tools and clients that go around a service's own app.
- **New, and a narrower question than the first ten's: at most 30,000 lines of Swift** (over: rcq-ios 137,000, verso 103,000, vvterm 245,000,
  wBlock 92,000, Publit 95,000). The largest of the first ten are left for later for what they are built on; a score here says nothing of such apps.
- **The first ten left**: Notflix, InfiniLink, BerkananLite, reeve, SwiftUICraft, ember-hackernews, ZhuJian, SeerrClient-iOS, nio, Counder.
  Bean-Juice, then Instagram-Clone-SwiftUI, stand in only for one that iOS's side cannot build or run.
- **Four cannot be built on iOS's side** (runs 51686305829 and 51694358803: Notflix, nio, BerkananLite and ZhuJian stop in their own or their
  packages' old code), so both stand-ins are in, and the same order was followed on, still before any was run: Impressia, Milestones and
  SwiftUI-2048. Passed over there: Swift-Evolution-Browser (its author's Firebase), SwiftUI-AI-Voice-Assistant (a key), MedoDelirio and
  romm-ios-app (over 80,000 lines), darrarski-app (no project of its own).
- **Their screens** (`screens.json`, `"unseen": 2`) were chosen from their sources. The bar is the same, and an app that does not compile fails.
- **InfiniLink is out as well, decided before any was run on Linux:** both its recorded screens show Apple's own Health sheet, never the app.
  So the ten are reeve, SwiftUICraft, ember-hackernews, SeerrClient-iOS, Counder, Bean-Juice, Instagram-Clone-SwiftUI, Impressia, Milestones
  and SwiftUI-2048.

**The score, with nothing fixed: 0 of 10 pass** (2026-12-25, at the commit before this section, the first ten's fixes all in).

| App | On Linux | What stops it |
| --- | --- | --- |
| Instagram-Clone-SwiftUI | runs | **fails by the second rule**: 24 of 24 pairs within 4 points and alike by eye, but the green message button at the top is laid out and not painted (a symbol with `renderingMode(.original)`) |
| SwiftUI-2048 | compiles, does not start | its window is made in the app delegate (`@UIApplicationMain`, no scene): `launch.mjs` knows only an `App` or a scene delegate |
| Counder | does not compile, 1 error | `Timer()`, the empty initializer |
| SeerrClient-iOS | does not compile, 3 errors | two causes: `gridCellColumns`, and `GridItem` is not `Equatable` |
| Milestones | does not compile, 4 errors | one cause: its own framework target, MilestonesCore, is not found by our build |
| SwiftUICraft | does not compile, 5 errors | one cause: `gridCellUnsizedAxes` |
| Impressia | does not compile, 12 errors of its own, 8 of OAuthSwift's | `gridCellColumns`, imports iOS brings along, CFString and CFData beside Foundation's |
| Bean-Juice | does not compile, 20 errors | CloudKit records' subscripts, the message composer (MessageUI) |
| reeve | does not compile, 25 errors, some 2,000 of its packages' | DES of CommonCrypto; SwiftNIO and its own C |
| ember-hackernews | not tried by the compiler | it has no Xcode project, only xcodegen's `project.yml`, which our build does not read |

- **The fixes made for the first ten do not show in the score.** Two of ten compile, as in the first ten.
- **What is left is mostly small**: in the nine apps the compiler was given, 572 of 594 of their own files are clean, and six apps
  (Instagram-Clone-SwiftUI, SwiftUI-2048, Counder, SeerrClient-iOS, Milestones, SwiftUICraft) are stopped by one or two causes each, as far as is seen
  before they run. Three of
  the ten are stopped by our tools (a project's own framework, xcodegen, the app delegate), not by anything drawn.
- **Compiling still decides, not drawing**: what gets as far as a screen is close to iOS.

### Seven of them, once fixed (2026-12-25)

The six stopped by one or two causes, and ember-hackernews once xcodegen, built for Linux, had written its project (our own build still does
not read `project.yml`). Beside the same recordings (within 1.5 points, at 402 by 874):

| App | Pairs | By eye | In use |
| --- | --- | --- | --- |
| SwiftUICraft | 408 of 408 | alike | breaks, places and picks blocks; **4 seconds a frame** on a machine without a graphics card (30 before each blur was kept to its own area) |
| Instagram-Clone-SwiftUI | 24 of 24 | alike | one screen |
| Counder | 9 of 9, two screens | alike | a time picked, started, counting down |
| SwiftUI-2048 | 2 of 3 (it deals its tiles at random) | alike | swipes merge and add tiles |
| SeerrClient-iOS | 6 of 6 | alike, but its address placeholder is grey where iOS shows a link's blue | typing an address and connecting reaches its "Cannot Connect" page; no server was tried |
| Milestones | 3 of 6: the other three are the date wheels, drawn in the same place and announced 75 points less tall | alike, but iOS shows the keyboard at once (a package reaches into UIKit for it) and ours does not | a milestone added with its title and date, listed, edited |
| ember-hackernews | 86 of 91, eleven screens, live stories (72 of 75 at the last run) | alike but for icons drawn by other hands, and a menu's word that is grey where iOS tints it | onboarding to its four tabs; slow, 5 to 9 seconds for a tap once the stories are in |

What was missing was general: cells across a grid's columns, date and number wheels, underlines and struck words, colour filters, tilted views
in perspective, symbols with colours of their own, a search field asked for around a stack. One was a fault that many apps would have met:
**a bar's items disappeared once a screen went from loading to loaded.** These seven are now tuned on too. The fourteen earlier apps
stand at 566 of 581 pairs within 4 points, and 24 apps walked through (every one here but EasyCrypto and ember-hackernews) crash once, at
pwnagotchi's own empty user name.

## A third ten, unseen (chosen 2026-12-25)

**Written before any of them was run, on iOS or on Linux, and before the second ten's gaps are closed.** Fixed in between are the six of the
second ten that are stopped by one or two causes: Instagram-Clone-SwiftUI, SwiftUI-2048, Counder, SeerrClient-iOS, Milestones, SwiftUICraft.

- **From** the second ten's own list, further down its order, by the same rules: no iPhone app drawn by SwiftUI is passed over (libraries, samples and demos,
  Mac apps, UIKit's Tote, SpriteKit's Flappy-Bird-Game), what asks for iOS 26 (iDex, OnsideTV, Loopr, OpenIntelligence, nimbra, Countdown) or for a
  key (UnsplashPhotosApp, ChatGPTSwiftUI, SwiftAI), what has over 30,000 lines (open-prompter, hermes-conduit, yourpods, dictus, Enve,
  PizzaHelperUnited), what is described for Tuist only (Whisperboard, dodamdodam), app stores and clients that go around a service's own app.
- **The first ten left**: qmreader-ios, freeband, Linkeeper, SwiftUI-Music-Player, Marconio, EchoRead, Harmony, reminders-app, ProseKeyAI, Reveil.
  SwiftUI_Tasks, DBMultiverse and MovieCatalog, the next ones, stand in, in this order, only for one that iOS's side cannot build or run.
- **Their screens** (`screens.json`, `"unseen": 3`) were chosen from their sources. The bar is the same, and an app that does not compile fails.
- **iOS's side cannot build Linkeeper** (an expression too long for the image's compiler) **nor Marconio** (a package of its imports AppKit), and
  EchoRead stops there as it starts (run 51730380581): SwiftUI_Tasks, DBMultiverse and MovieCatalog are in, as said above.
- **Reveil stops as it starts on iOS as well** (its one recorded screen is the phone's own), and no stand-in is left: **nine are scored**, said here before
  any was run on Linux. freeband and reminders-app were recorded with a few types spelled out and a watch version raised for the image's Xcode
  (`respells`, `settings`; runs 51745427454 and 51755791950).
- **Another app's question lies over the first screens of DBMultiverse and MovieCatalog** ("Tasks" asks to send notifications): what is behind is read as usual, and
  judged by eye through it.

**The score, with nothing fixed: 0 of 9 pass; none compiles** (2026-12-25, motu `fce92e0b`, the engine at `4b412785`).

| App | Own files clean | What stops it |
| --- | --- | --- |
| SwiftUI-Music-Player | 2 of 3 | one cause: colours written as `#colorLiteral` |
| SwiftUI_Tasks | 7 of 8 | one cause: a date written in a text with its formatter, `"\(date, formatter: f)"` |
| qmreader-ios | 12 of 13 | one cause: the Translation framework |
| reminders-app | 26 of 26 | its packages (ComposableArchitecture, CombineSchedulers, CustomDump): 15 errors, the Darwin process calls among them |
| DBMultiverse | 70 of 73 | SwiftData's versioned schemas and migration plans; one closure |
| ProseKeyAI | 32 of 36 | CFString and its notifications; AIProxy's audio |
| freeband | 67 of 100 | Bluetooth, zlib, CommonCrypto's AES, charts' descriptions for VoiceOver; 52 errors are `#Predicate`, whose macro the survey does not load: ours |
| Harmony | 78 of 93 | MusicKit, MediaPlayer, iCloud files; swift-collections |
| MovieCatalog | 180 of 184 | Realm, a database written in C++ |

- **Three rounds say the same: 2, 2 and 0 apps compile at first sight.** 474 of these nine's 536 own files are clean (88 %; 407 of 436 without
  freeband), but an app needs all of its files, and each app asks for one thing nobody asked for before.
- **How close drawing is to iOS is not what is measured here:** none gets as far as a screen. The 26 apps compared so far were each fixed first; they are
  near iOS in the tables above, with what still differs written beside them.
- **Five of the nine are one or two causes away** (the first five), as six of the second ten were. Closing the gaps of the apps just looked at does
  not reach the next ones: the list to work from is what stops the most apps of many, which the survey counts without a Mac.

## A hundred apps at once (2026-12-25)

**Written before any was fetched.** The gaps to close are now chosen by how many apps each stops, not by the last apps looked at. From the second ten's own list of 734,
in its order: the third ten ended at the 326th. The next 308 are surveyed (those that hold an iPhone app drawn by SwiftUI, at most 30,000 lines, not for
iOS 26 only). **The last 100 are left untouched**, neither fetched nor read: the next unseen apps to score come from them.

**166 apps held up to those rules.** Every round fixed the gaps that stopped the most apps first, in the frameworks and in how a source is read, never for one app:

| | Compile whole | Lost |
| --- | --- | --- |
| Before anything | 50 of 165 (30 %) | |
| Round 1: 26 more Apple frameworks, zlib, everyday calls | 79 of 166 | none |
| Round 2: stand-ins for Firebase and SDWebImage, packages with C of their own | 85 of 166 | none |
| Round 3: what one or two lines asked | 91 of 166 | none |
| Round 3 again: two modules had not been rebuilt, four small gaps | **95 of 166 (57 %)** | none |

**Size decides.** Many of the 166 are samples and small demos, kinder than the apps picked by hand:

| An app's own files | Before | After |
| --- | --- | --- |
| 1 to 9 | 17 of 33 | 24 of 29 |
| 10 to 29 | 25 of 67 | 43 of 71 |
| 30 to 99 | 8 of 49 | 24 of 50 |
| 100 and more | 0 of 16 | 4 of 16 |

(More is read of some apps than at first, which moves a few between rows.) 5,959 of their 6,443 own files have no error.

**Compiling is not running, so a sample was run**: every fourth of the apps that compile now and did not before, by name, and social-network, a client of Firebase:
SwiftNFC, duology, Calculator_UI, Inpenso, ColorStripe, SwiftTheming, nuk-unofficial-app, sim-agentation, SwiftUI-experiments, MakeItSo, SwiftUIGraphs, SwiftUIKit, social-network.

- **All 13 build and link. 10 opened at first; 3 stopped as they started**, each for something any app may ask: an enum's value that no stand-in had an answer for
  (now its first case, said once in the log), one that asked itself for ever by its raw value, the group a keychain item belongs to. **All 13 now open and are walked for up to a minute, every
  control tapped, without a stop.**
- **They have not been compared with iOS**: nobody recorded them there. By eye their first screens are whole, but for the page sim-agentation makes in UIKit, which is empty, and nuk-unofficial-app's weather and news, which wait for a server that was not reached.
- **Icons**: of the 2,053 places where the 166 name a symbol, 87 % had a drawing; 121 more from the same open sets make it 92 %.

**What stands in, and what it does not do.** Firebase is a signed-out account and a database in memory; nothing is sent. SDWebImage loads as AsyncImage does. StoreKit's
signatures, Bluetooth, NFC, music and Live Activities compile and find nothing. An app whose use is one of these opens, and cannot do its main task here.

**What still stops the other 71**: 17 have five errors or fewer, 38 twenty or fewer, 16 over a hundred (most of those in large packages: MLX, llama, AWS's, NIO's TLS). What is left is
seldom shared: no gap stops more than a few apps, so another round of this kind would win fewer than these did. Named most: Objective-C's run time (asking an object for a value by name), Accelerate, HealthKit's samples,
Core Text glyph by glyph, and packages in C++ or already compiled for iOS (Realm, Lottie).
**The third ten, measured again without working on it: 4 of 9 compile** (SwiftUI-Music-Player, qmreader-ios, SwiftUI_Tasks, DBMultiverse), 0 before. They are not run or compared here, and
they are no longer unseen: most of what stopped them was on the list above.

**Nothing that worked is lost**: the corpus beside iOS is the same on every count (1595 · 1382 · 1360 · 1346 of 1652; held out 220 · 174 · 165 · 163 of 275; iPad 1380 · 1198 · 1158 · 1148), the 14 apps compared
with iOS keep 566 of 581 elements within 4 points, and 24 of 25 earlier apps are walked without a stop (pwnagotchi.app reads a file it does not have).

**What this does not say**: whether an unseen app passes the bar. That is the next ten, from the 100 left untouched.

## A fourth ten, unseen (chosen 2026-12-25)

**Written before any of them was run, on iOS or on Linux**, after the hundred apps' gaps were closed: did working on many at once help an app nobody looked at?

- **From** the 100 left untouched at the end of the list, in its order, by the same rules. 29 of them were fetched to be checked; the others say themselves that they are libraries, samples,
  notes, agents' tools or React Native's. Passed over: samples and demos (NCDP2023, SwiftUI_Demos, legendary-Animo, NewsAppSwiftUI's lessons, tube-status-ios, which calls itself one), what asks for
  iOS 26 (PocketDex, Clipbara, HomeRoll, uPic, JalaliCalendar), what has over 30,000 lines (ETOS-LLM-Studio, coucou, Swiftfin, legado-ios, sonleaf, Surround), what needs keys its repository leaves out
  (caaaption), a project the image's Xcode has no reader for (CCIP-iOS, whose project has no project.pbxproj), no iPhone app (ios-calculator-clone, iPad only; spiro, a playground; Gepetto, a package), and tools that go around iOS's protections (Eagle, StikDebug).
- **The ten left are all there are**: Cards, Mocolamma, GenerativeArt-SwiftUI, Candy-Crush-iOS-Game, nextcloud-passwords-ios, AetherPlayer, LightBulb, KnotClock, HandDrawn, Clendar.
  tube-status-ios stands in only for one that iOS's side cannot build or run. After it the list is used up: a next batch needs a new search.
- **Kinder than the third ten in size**: four have under 2,000 lines, where the third had two. The other six have 3,000 to 25,000.
- **Their screens** (`screens.json`, `"unseen": 4`) were chosen from their sources. The bar is the same, and an app that does not compile fails.
- **What cannot be alike on both sides**: Candy-Crush deals its board and GenerativeArt draws its picture at random; what is chance is judged by eye for its kind, not its place.

- **iOS's side cannot build Mocolamma nor nextcloud-passwords-ios**: both ask for an SDK newer than the image's (run [51817837496](https://github.com/Scorbutics/motu/actions/runs/51817837496)). tube-status-ios is in, and no other is left:
  **nine are scored**. Three were recorded in a second run ([51821589681](https://github.com/Scorbutics/motu/actions/runs/51821589681)) for what their project files lack (LightBulb's preview folder, Clendar's pods, tube-status-ios's workspace), and Candy-Crush
  again with its board dealt, a screen added after seeing it on Linux because an icon looked wrong there.

**The score, with nothing fixed: 0 of 9 pass; 6 of 9 compile, open and stay open** (2026-12-25, motu `472de328`, the engine at `97387e44`).

| App | On Linux | Within 4 points | Its main task | What fails it |
| --- | --- | --- | --- | --- |
| Candy-Crush-iOS-Game | runs | 8 of 8 (the board, dealt at random, lies the same) | a match dragged, scored | one icon: `oval.portrait.fill` is drawn hollow. The nearest to passing |
| LightBulb | runs | 3 of 3 | not tried | white where iOS is dark (`preferredColorScheme` at the app's root); the lamp's light covers where it should tint |
| GenerativeArt-SwiftUI | runs | 18 of 18 | fails | the picture it makes is black; Share stops it |
| KnotClock | runs | 9 of 14 | a countdown added | the bar's buttons lie closer than iOS's; a swipe does not put its sheet away; its settings are not compared for that |
| Cards | runs | 11 of 20 | a card added | the bar's buttons again; a material twice as dark; fields' prompts not centred; an icon's badge missing |
| tube-status-ios | runs | 3 of 3, without its content | not known | its lines come from a server this machine does not reach; a tab's icon is missing |
| HandDrawn | does not compile | - | - | 17 errors: Core Image, Vision, gestures' touches |
| Clendar | does not compile | - | - | Siri's shortcut buttons, a receipt pod |
| AetherPlayer | does not compile | - | - | FFmpeg, as compiled libraries for Apple's systems |

- **Compiling is what the hundred apps changed**: 2, 2 and 0 of the first three rounds, 6 of 9 here (these are smaller: the six have 300 to 3,800 lines).
- **Looking right is not**: none of the six passes, and five of them for what is drawn. Of the 66 things paired by what they say outside the random board, 52 are within 4 points, and the 14 others are mostly one cause: **the spacing of
  a navigation bar's buttons**, in both apps that have several.
- **The causes are few and general**: the bar's buttons, a root's colour scheme, a picture drawn with Core Graphics, prompts' alignment, a sheet's swipe, three icons.

### After fixing what those six apps showed (2026-12-25)

**This is not a new score: these apps are no longer unseen.** The table above stands as the fourth ten's result, 0 of 9. What follows says whether the causes it found are gone.

| App | Within 4 points, before | Now | By eye |
| --- | --- | --- | --- |
| Candy-Crush-iOS-Game | 8 of 8 | 8 of 8 beside the random board | its candies are iOS's |
| LightBulb | 3 of 3 | 3 of 3 | dark, and its light tints the words as on iOS |
| GenerativeArt-SwiftUI | 18 of 18 | 18 of 18 | its picture is drawn; Share opens an empty sheet, where iOS has its own |
| KnotClock | 9 of 14 | 46 of 46 (its settings are compared now) | the same |
| Cards | 11 of 20 | 18 of 20 | the card's material within two levels of 255 of iOS's colour; the two left are icons 3 points off |
| tube-status-ios | 3 of 3, empty | 6 of 8, with its lines (the server answered this time) | the same; the first two lines 5 to 6 points lower |

- **What iOS does with a bar's items** was asked by a small app of motu's, `oracle/apps/record/Bars` (18 pages, run [51826904194](https://github.com/Scorbutics/motu/actions/runs/51826904194)): 8 points on each side of every button, 8 between
  items, and only the outermost item at each edge gives up its outer 8. A `Label` has 11, and hangs in the margin. Every page matches, but for the middle item of a bottom bar (7 points) and sizes of 1 to 3 points.
- **Pictures an app draws** (`UIGraphicsImageRenderer`, `UIGraphicsBeginImageContext`, a bitmap `CGContext`, `ImageRenderer.uiImage`, `CGImage.cropping`) are recorded, painted by Skia and given back as an image. Nobody can read or
  write their pixels in memory yet.
- **Two faults no app's score had shown**: a loop whose `if` leaves an item out counted it all the same, so a picker had an option twice; and a picture drawn while a view is being made stopped the app (GoCycling draws its medals
  so).
- 113 more symbol names have a stand-in, sized by iOS but for a few (run [51828801794](https://github.com/Scorbutics/motu/actions/runs/51828801794)); nine names apps use are not iOS 18's, and show nothing on either side.

## A fifth ten, unseen (chosen 2026-12-25)

**Written before any of them was run, on iOS or on Linux.** The first list is used up, so this is a new search.

- **From** GitHub's repositories of topics `swiftui` and `ios`, in Swift, not archived, with 10 to 29 stars (the first list began at 30): 750, of which 543 have a licence, are no fork and are in no earlier list here. They are taken in
  the order of the SHA-256 of their names, so that nobody picks.
- **Not the same kind of app as before**: less known, and most of this year. A better or a worse score than the fourth's says something of that too.
- **Passed over among the first 115**: the libraries, samples, demos, notes and agents' tools, by what they say of themselves (minikin/swiftui-mapkit, shameemreza/podcastappui and firmach/CreditCards among them); what asks for iOS 26 or
  later (ios-eras, shio, Cloudified, NextSunnyDay-iOS, jotto, Sprite-Cutter, horoscope); over 30,000 lines (valdis-ai, pennant); what needs keys, a service or compiled libraries its repository leaves out (DiaryApp, weather-app-swift, gpt-teacher); mostly UIKit
  (weatherkit-weather-app); and what goes around a service, a filter or iOS's own installs (Livebox, Fetchy, KickUnblock, BiliArknights-IPA-Patcher, SignOs, Neiro, MuseDPI, JMComic-iOS). Those read no further than their
  descriptions, past the tenth that holds, are not listed.
- **The ten**: ProFlix, rick-and-morty-app, Recap, LatteCam, Lingo-lens, SwiftLift, box2boxcam-ios, yuyin, XiaoWaiStudio-iOS, NSChat. They have 950 to 11,700 lines.
- **Standing in, in this order**, only for one that iOS's side cannot build or run: Backtrack, QuickCode, QR-Share-Pro, StitchCounter.
- **Three lean on hardware**: LatteCam (camera, a streaming package), Lingo-lens (ARKit, Core ML) and box2boxcam-ios (camera, DockKit). They stay: the rules do not pass over them, and an app that does not compile fails.
- **Their screens** (`screens.json`, `"unseen": 5`) were chosen from their sources. The bar is the same. The camera, the microphone and the like are refused beforehand on both sides.

- **iOS's side cannot build four of the fourteen** (run [51857508525](https://github.com/Scorbutics/motu/actions/runs/51857508525)): box2boxcam-ios (its models are not in its repository, which its sources did not say), yuyin (the image's compiler
  finds an operator ambiguous), NSChat (one of its packages is gone) and QR-Share-Pro (Xcode refuses its shortcuts' phrases). Backtrack, QuickCode and StitchCounter are in, in the order written. The three taken out would not have compiled on Linux either.
- **Recap was recorded in a second run** ([51862506462](https://github.com/Scorbutics/motu/actions/runs/51862506462)): its scheme bears another name than its project, which was written wrong here.

**The score, with nothing fixed: 1 of 10 passes; 2 of 10 compile, and one of the two never shows a screen** (2026-12-25, motu `c51dd730`, the engine at `5ca5209f`).

| App | On Linux | Within 4 points | Its main task | What fails it |
| --- | --- | --- | --- | --- |
| **StitchCounter** | runs, 0 crashes | 52 of 52, all within 1.5 | patterns typed, counted as its own rules count them, cleared | **passes**. By eye its two screens are iOS's |
| rick-and-morty-app | compiles, then never answers | - | - | its grid (`LazyVGrid`) is given an endless height, and its layout is made again without end |
| ProFlix | does not compile, 1 error | - | - | a Core Data class's `init()` with no context (in a preview) |
| XiaoWaiStudio-iOS | does not compile, 2 errors | - | - | a picture saved to Photos, and Core Image's QR code maker |
| Backtrack | does not compile, 2 errors | - | - | an Objective-C trick to change its icon |
| SwiftLift | does not compile, 5 errors | - | - | one cause: SwiftData's `PersistentIdentifier.id` |
| Recap | does not compile, 1 error of its own, 5 of its packages' | - | - | one expression the compiler gives up on; `CTFontCreateWithGraphicsFont`; `URLSession.AsyncBytes` |
| QuickCode | does not compile, 9 errors | - | - | one cause for most: `DocumentGroup`, the scene of apps that open documents |
| Lingo-lens | does not compile, 73 errors | - | - | ARKit and SceneKit |
| LatteCam | not tried by the compiler | - | - | it has no Xcode project, only xcodegen's description; its streaming package needs VideoToolbox, which is not there |

- **The second unseen app that passes, in five rounds**, after the first round's uray (this said "the first" until 2026-12-26, wrongly). It is also the smallest of these (691 lines), and a stand-in: of the ten first chosen, none passes.
- **Fewer compile than in the fourth ten**, 2 of 10 after 6 of 9. What the hundred apps taught does not carry to every app; and these are another kind of app, newer and leaning more on hardware and services.
- **Compiling is again what decides**: five of the eight that do not are stopped by 1 to 6 errors each, about ten causes in all, most of them small. Two need whole frameworks (Lingo-lens, LatteCam).
- An error count is a lower bound, as ever: what lies behind the first errors is seen once they are gone.

### After fixing the small causes that stopped six of them (2026-12-26)

**This is not a new score: these apps are no longer unseen.** The fifth ten's result stands, 1 of 10. What follows says whether the causes it found are gone.

| App | Before | Now, within 4 points | By eye and in use |
| --- | --- | --- | --- |
| rick-and-morty-app | never answered | 60 of 60 | the same as iOS; its character's picture is 361 points wide where iOS has 375 |
| XiaoWaiStudio-iOS | did not compile | 19 of 19 | its business card is drawn, with a QR code that reads back |
| SwiftLift | did not compile | 65 of 67 | the same but for its three figures (stand-ins) and an empty chart's label |
| Backtrack | did not compile | 42 of 43 | **one picture is missing**, the app's icon beside its name |
| ProFlix | did not compile | **13 of 31** | everything is there, but on iOS its bar is 5.7 points lower than in any other app recorded, and so is all under it; not explained |
| Recap | did not compile | **still does not** | its packages do; its own 900-line `body` is more than the compiler takes, even with four times its memory. No single wrong line was found |

- **So three of the six meet the bar now** (rick-and-morty-app, XiaoWaiStudio-iOS, SwiftLift). 32 screens walked in the five that run, no crash at the end; the first walk found one, a picture in a `Canvas`.
- **What iOS leaves between a text and a scroll view** was asked by a small app of motu's, `oracle/apps/record/Scrolls` (11 pages, run [51873914604](https://github.com/Scorbutics/motu/actions/runs/51873914604)); all 53 items match now.
- **Nothing earlier moved**: the corpus and what is held out are the same at every stage, 567 of 581 on the fourteen apps, no crash.

## A sixth ten, unseen (chosen 2026-12-26)

**Written before any of them was run, on iOS or on Linux.** From the fifth ten's search and by the same rules, from where that stopped: the 116th of the 543, in the order of the SHA-256 of their names.

- **Passed over among the next 89**: the libraries, samples, demos and tools for makers, by what they say of themselves (kieranb662/Wordle-Guesser and DeimanteValunaite/SwiftUI-Expense-Tracker, which has no project either, among them); what asks for iOS 26 or later (My-Assets,
  Chogumi-iOS); over 30,000 lines (gaal-health); what needs keys, a server of one's own, a model or data its repository leaves out (agentslate, Control, god-ios, my-links, opencodex, metropolist, EPGPlayer, local-ai, anyssh, swiftbible, cairn,
  healthysync, my-finance, GenauTapi, rarime-ios-app); mostly UIKit (TextGenius); and what goes around a filter, a service or iOS's own installs (brownbear, Mandela-Legacy, BatSign). Those read no further than their descriptions are not all listed.
- **The ten**: ZoneInfo, BoulderLogbook, open-habit, Google-Blogger-iOS-App, pelicula, TempBox-SwiftUI, XCAWAStickerMaker, minesweeper_swiftui, Wordle-Like-iOS-Game, GeoBus-iOS. They have 795 to 21,700 lines.
- **Standing in, in this order**, only for one that iOS's side cannot build or run: live-wallpaper, IDResistors, Tsuki.
- **What may weigh on the score**: ZoneInfo is one map with pins, and GeoBus is mostly a map: Apple's tiles are not to be had here. BoulderLogbook is made with the Composable Architecture, a big package of macros. They stay: the rules do not pass over them.
- **Their screens** (`screens.json`, `"unseen": 6`) were chosen from their sources. The bar is the same.

- **iOS's side cannot use four of the thirteen** (run [51877071269](https://github.com/Scorbutics/motu/actions/runs/51877071269), then [51882522806](https://github.com/Scorbutics/motu/actions/runs/51882522806) and [51885038072](https://github.com/Scorbutics/motu/actions/runs/51885038072)): Google-Blogger-iOS-App (its sources do not compile there either), GeoBus-iOS (its secrets file is not in its repository), TempBox-SwiftUI
  (stops as it opens) and BoulderLogbook (asks for iOS 18.6, and the simulator has 18.5; lowered to 17.4, as our recording does, one of its packages does not compile). All three standing in are used, so **nine are scored, not ten**. The four taken out would not have passed on Linux either: none compiles.
- **Minesweeper was recorded three times**: iOS puts Game Center's own sign-in sheet over it, which has to be cancelled by position.

**The score, with nothing fixed: 0 of 9 pass; 3 of 9 compile, and one of the three stops as it opens** (2026-12-26, motu `fd3fc837`, the engine at `b82cd10d`).

| App | On Linux | Within 4 points | Its main task | What fails it |
| --- | --- | --- | --- | --- |
| minesweeper_swiftui | runs, 0 crashes | 6 of 11 | played: squares opened, hints, flags, a game lost | **the game's back button is missing**, and the page is 38 points too high for it (`navigationBarItems` on a pushed page without a title). Its first screen is iOS's but for the rounded letters of its title; the brain is drawn from the front |
| Tsuki | runs, 0 crashes | 17 of 21 | needs a server of one's own, on neither side | three headings and an icon are read with other frames, though they are drawn in place; its grey placeholder bars are too pale and end in "…"; `*ERROR*` is not in italics |
| Wordle-Like-iOS-Game | compiles, **stops as it opens** | - | - | its lists of words are data in its asset catalog (`NSDataAsset`), which is not read |
| live-wallpaper | does not compile, 4 errors | - | - | video written with AVFoundation, `CGSizeMake` |
| IDResistors | does not compile, 6 errors | - | - | one cause: `MeasurementFormatter`, which Linux's Foundation does not have |
| ZoneInfo | does not compile, 8 errors | - | - | small ones in dates and time zones; it is also a map |
| open-habit | does not compile, 8 errors | - | - | iCloud sharing (CloudKit) |
| pelicula | does not compile, 11 errors, all in a package | - | - | KeychainAccess: passwords shared with web sites |
| XCAWAStickerMaker | does not compile, 60 errors | - | - | a package that generates its code as it builds, and an Objective-C one |

- **Six rounds, 57 unseen apps, two that pass** (uray in the first, StitchCounter in the fifth): this is not a rising line. After each round the apps it showed are mended, and the next ones are stopped by other causes.
- **Compiling is again what decides**: five of the six that do not are stopped by 4 to 11 errors.
- What runs looks close at once: Minesweeper's and Tsuki's first screens are iOS's by eye but for icons and rounded letters. One missing button is enough to fail, and should be.

## Some two hundred more apps at once (2026-12-26)

**Written before any was fetched.** After six rounds of ten the lesson is the same: what stops an unseen app is a gap no app asked about before. So, as with the first hundred, the gaps are now chosen by how many apps each stops.

- **From two lists**, in the order of the SHA-256 of the names: the fifth ten's search (10 to 29 stars) from where the sixth ten stopped, its 233rd to 443rd, 211 names; and a new search, the same with 5 to 9 stars (696 found, 458 with a licence, no fork, in no
  earlier list), its first 190. 401 names; those that hold an iPhone app drawn by SwiftUI, at most 30,000 lines and not for iOS 26 only, are surveyed, by the same program as before.
- **Left untouched**, neither fetched nor read, for unseen scores to come: the last 100 of the first and the last 268 of the second.
- **What was thought wrong**: that the stubs of Apple's frameworks hold only what apps were counted to use. Nearly all are generated whole. What an app finds missing is what the generator dropped because it did not compile on Linux, what motu writes by hand (Core Data, SwiftData, Core Text), Foundation, or
  SwiftUI's own.

**185 apps held up to those rules.** The engine at `b82cd10d` with motu at `3a589557` before, what this section is committed with after:

| | Compile whole | Lost |
| --- | --- | --- |
| Before anything | 76 of 185 (41 %) | |
| Round 1: SceneKit, ARKit and HealthKit whole; the dropped parts of AVFoundation, Core Image, Vision, CloudKit and others; SQLite | 94 of 185 | 1, by a name of ours that hid its own (mended) |
| Round 2: StoreKit, Network and MetalKit with less dropped; iCloud's records and sharing; measures written as text | 101 of 185 | none |
| Round 3: what one or two lines asked | **102 of 185 (55 %)** | none |

**The first hundred, surveyed again: 99 of 166** (97 when they were left). They were not worked on.

| An app's own files | Before | After |
| --- | --- | --- |
| 1 to 9 | 25 of 42 | 29 of 42 |
| 10 to 29 | 34 of 70 | 41 of 70 |
| 30 to 99 | 16 of 61 | 29 of 61 |
| 100 and more | 1 of 11 | 3 of 11 |

(One app is not read.) 5,403 of their 6,017 own files have no error.

**The sixth ten, measured again: 5 of 9 compile** (3), **and all five open.** They are no longer unseen; what stopped them was worked on. Beside the iOS recordings of before, within 4 points or less:

| App | Before | Now |
| --- | --- | --- |
| Wordle-Like-iOS-Game | stopped as it opened | 92 of 96: its lists of words are read, and an image inside a text (`Text(Image(…))`) is drawn; it was blank |
| IDResistors | did not compile | 15 of 15: symbols of its own, saved again by a drawing program, were read at the wrong scale and made the page wider than the screen |
| minesweeper_swiftui | 6 of 11 | 11 of 12: the back button is there (`navigationBarItems` was lost under a `.sheet`) |
| pelicula | did not compile | its first screen, 5 of 5; no more was recorded that can be reached |
| Tsuki | 17 of 21 | 17 of 21 |

**Compiling is not running, so a sample was run**: every third by name of the 26 that compile now and did not. All nine build; **eight open and are walked without a stop, one stops** (Particlized: it draws with Metal, which there is none of).
None has been compared with iOS. By eye, four are whole (CaptureFlow, MyCardBook, PrivacyScreen, plantly but for pictures the survey had not kept), and four have nothing to do here: CreateWorkoutSampleData says the device has no health data, the ARKit demo has no camera,
Yamler edits documents and iOS's document browser is not made, CVAG is a sheet over an empty page, whose cause was not looked for.
**So of nine that compile now, about four could be used.** The number of apps that compile says more than the number that work.

**What stands in, and what it does not do.** SceneKit, ARKit, HealthKit, StoreKit, CloudKit and Core ML compile and answer with nothing: no scene, no camera, nothing to sell. SQLite is the system's own and works; HealthKit's units convert. A tab's badge is not drawn. `scrollPosition` and `scrollTargetBehavior` are made from Apple's
documentation; no recording of iOS has checked them.

**What still stops the other 83**: 21 have five errors or fewer, 42 twenty or fewer, 18 over a hundred. Most are alone in their reason: a file or key the app keeps out of its repository, a package in Objective-C or already compiled (Realm, Google's sign-in), Metal's own shaders, MIDI, code for the Mac.
**No gap left is met in more than four of them, and nearly always beside others**, so another survey of this kind would not pay.

**Nothing that worked is lost**: the corpus beside iOS is the same on every count (1595 · 1382 · 1361 · 1347 of 1652; held out 220 · 174 · 166 · 164 of 275; iPad 1380 · 1198 · 1158 · 1148), the 14 apps compared with iOS keep 567 of 581 elements within 4 points, SwiftLift 65 of 67, XiaoWaiStudio-iOS 19 of 19 and
rick-and-morty-app 60 of 60. The last one is slow: 7 to 14 seconds of work for a page of 200 pictures, as before; its fourth screen was first shot before its rows had arrived.

## A seventh ten, unseen (chosen 2026-12-26)

**Written before any of them was run, on iOS or on Linux.** From the two lists left untouched above and by the same rules, each in the order of the SHA-256 of their names: the last 100 of the first, which it uses up, then the last 268 of the second from their start. Only descriptions, sizes, projects and sources were read.

- **Passed over in the first**: libraries, samples, course work and tools for makers; over 30,000 lines (the_tin, lorvex, Luma-Music, Graphite, life-dashboard, AccessibleReality); what asks for iOS 26 or later (Sprite-Catalog, DuoBird); what needs keys or files its repository leaves out (Fit-Vein, Yume-Swift, SwiftfulShopping, NewsUI, SMHS,
  graphnote, Twitter-SwiftUI, pocket-ai-lab), or a server, a computer or a sign-in of one's own for all but its first page (warpinator-swift, finalproject-gitspace, DSH_Mobile, pi-remote-ios, paseo-native, nearclip, CrocApp and others); no Xcode project (green-grass-ios); mostly UIKit (Breathy); and what goes around a service or paid content.
- **And two that would have said nothing**: Guia-SwiftUI-Ilustrado, the pages of a book whose app shows one line of text, which would have passed for free; and radio-player-ios, whose list of stations is no longer served, which shows an empty list anywhere.
- **Passed over in the second**, up to the last one taken: the same kinds, FogMap (its Firebase file is not there), CovidStatApp (its service is gone), OnBoard (iOS 26), JoyRant (an account).
- **The ten**: ToDoAppCoreData, Msea, TricksHighlighter, Racoon-Account-Book, StrikeOut, ClockApp, maby, Quizzo, CookieJar, Poliplanner-iOS. They have 551 to 18,100 lines.
- **Standing in, in this order**, only for one that iOS's side cannot build or run: CardWise, WeatherAPP, Subscription-Manager.
- **What may weigh on the score**: Msea and CookieJar are forums, and Quizzo asks a random question: what they say changes between one recording and the next, so only what stays the same is measured, and the rest is judged by eye. Poliplanner is made with ten pods, one of which writes code as it builds. ClockApp shows the time.
- **Their screens** (`screens.json`, `"unseen": 7`) were chosen from their sources. The bar is the same.

- **iOS's side cannot use three of the thirteen** (run [51936490132](https://github.com/Scorbutics/motu/actions/runs/51936490132)): Poliplanner-iOS, CardWise and WeatherAPP do not compile there. The last stand-in, Subscription-Manager, takes Poliplanner's place, so **ten are scored**. None of the three compiles on Linux either.

**The score, with nothing fixed: 2 of 10 pass; 5 of 10 compile, and one of the five stops as it opens** (2026-12-26, motu `b1b1fd16`, the engine at `b167258a`).

| App | On Linux | Within 4 points | Its main task | What fails it |
| --- | --- | --- | --- | --- |
| ToDoAppCoreData | runs, 0 crashes | 41 of 41 | a task written, given its icon, added and listed | **passes**. One icon is another drawing (`checklist`: two ticks, where iOS has a ticked circle over an empty one) |
| Quizzo | runs, 0 crashes | 10 of 10 | a whole game, ten questions to its results | **passes** (how it was measured is below) |
| StrikeOut | runs, 0 crashes | 24 of 27, **89 %** | a list made, an item added and ticked | one element short of the bar. Two of the three are rows of a colour picker, read with another frame though drawn in place; the third is a text editor's placeholder, 5 points low. A tab in a text is drawn as an empty box. Its sheet for a new item takes 4 to 5 seconds |
| ClockApp | runs, 0 crashes | 72 of 94 | an alarm set, the stopwatch run | the app asks for Courier, and gets a font that is neither it nor of one width: its big time looks different and pushes what is under it 10 points down. **11 to 16 seconds for a tap** on the alarm's page, about 4 on the others |
| Subscription-Manager | compiles, **stops as it opens** | - | - | its scene delegate asks for the application's delegate, and there is none |
| TricksHighlighter | does not compile, 3 errors, all in a package | - | - | a syntax highlighter; `TextFormattingCommands` |
| CookieJar | does not compile, 11 errors | - | - | `backtrace`, the SwiftUI attributes of an `AttributedString`'s runs, a sheet's delegate |
| Racoon-Account-Book | does not compile, 14 errors, all in packages | - | - | SwiftDate; SwiftSpeech's entries for Xcode's library (`LibraryContentProvider`) |
| maby | does not compile, 17 errors | - | - | two causes: `Date.ComponentsFormatStyle`, `SectionedFetchRequest` |
| Msea | does not compile, over 200 errors | - | - | Kanna, an HTML reader over libxml2; Umeng's analytics; `IntentsUI` |

- **How Quizzo was measured**: its questions come at random. In the first shot Linux drew one of three lines and two answers where iOS had four lines and four answers, and 5 of 8 were in place. In a second game Linux's first question had iOS's shape; that one is the 10 of 10. The words of the question and its answers are not the same, so they are not counted.
- **Speed is not in the bar, and should be.** ClockApp would fail without it. An app that answers after ten seconds cannot be used, whatever its layout.
- **Seven rounds, 67 unseen apps, four that pass**, two of them in this one, the best so far. Ten apps are few: from 0 of 9 to 2 of 10 may be chance. Half compile, as in the survey of 185 (55 %), against a third in the sixth ten.
- **The bar of 8 of 10 is far**: were all four that open to pass, it would be 4.

### The seventh ten, once mended (2026-12-26)

**No longer unseen: this says what the ten were short of, not how a new app fares. For that, the score is still 2 of 10.** The same recording of iOS (run [51936490132](https://github.com/Scorbutics/motu/actions/runs/51936490132)), the same bar.

| App | Within 4 points | Its main task | What is left |
| --- | --- | --- | --- |
| ToDoAppCoreData | 41 of 41 | as before | passes |
| Quizzo | 10 of 10 (when its question has the recording's shape) | as before | passes |
| StrikeOut | 25 of 27, 93 % | as before | passes; the two are rows of a colour picker, drawn in place |
| ClockApp | 94 of 94 | as before | passes |
| Subscription-Manager | 20 of 20 | a subscription written, given a category, added and listed | passes |
| maby | 77 of 78 (76 at night, a longer time moving the date beside it) | a baby added, a diaper change saved and found in the journal | passes |
| Racoon-Account-Book | 63 of 63 | an expense saved, the totals follow | passes, with the permission to listen granted from outside, as no page asks for it here |
| CookieJar | 57 of 59, the two of live content | the pages walked; its forum was closed for repairs, so no post was opened | **one icon of its tab bar is missing**: the app draws a system symbol into an image. Not mended: no other app here does |
| TricksHighlighter | - | - | 1 error, in a package. Its colours need a JavaScript engine, which is not here |
| Msea | - | - | over 200 errors, as before |

**Seven of ten pass, an eighth is short of one icon, two do not compile.**

- **The speeds above were of a debug build, and unfair to it.** Built as an app is for its users (`MOTU_APP_OPTIMIZE=1`), ClockApp opens in 3 seconds and answers in 0.8 to 1.3, StrikeOut in 0.25 to 0.4, its sheet in 1. The others take 0.1 to 1.2. A sheet costs the most, nearly all of it in drawing; why has not been looked into.
- **What driving the main tasks found, and the elements in place did not**: maby compiled and had its screens in place, and stopped at the first change saved; then the change did not show in its journal. The second cause was wide: a list of sections made from data, in a tab opened after a while, came up empty, and rows after such sections were never shown, in any app.
- **Wide causes mended**: names of fonts in any case and Courier; a stack as large as its guides place its views; a value published as it is subscribed to; a picker's and a label's tint; the width of emoji and of a bar's items; sectioned fetches; an enumeration kept by Core Data; ImageIO, which was not there; an application's delegate beside a scene's.
- **Nothing that worked is lost**: the iPhone and held-out counts beside iOS are the same (1595 · 1382 · 1361 · 1347 of 1652; 220 · 174 · 166 · 164 of 275), the iPad's rise by three (1380 · 1198 · 1161 · 1151). The 14 apps keep 565 of 581 elements within 4 points, 567 before: the two stand beside the hour in dime, wider at 11:52 PM than at the recording's 6:10.

## An eighth ten, unseen (chosen 2026-12-27)

**Written before any of them was run, on iOS or on Linux.** From the second list left untouched (5 to 9 stars), after the seventh ten's last (its 247th of 458), in the order of the SHA-256 of their names. Only descriptions, sizes, projects and sources were read.

**The bar now has a fourth part: speed.** An app passes when

1. at least 90 % of the elements it shares with iOS are within 4 points;
2. nothing is missing by eye;
3. its main task, written below, works from start to end;
4. **a tap is answered in about one second.** Measured on a build as an app's users get it (`MOTU_APP_OPTIMIZE=1`), over each tap of the screens and of the main task: the time the machine works to play the two seconds that follow it. Up to 1.0 s passes; 1.0 to 1.3 is "about", and is said; more fails. Opening the app, and what waits for a network, are told apart and not counted.

| App | Its main task, chosen beforehand | Lines |
| --- | --- | --- |
| Gym-Routine-Tracker-Plus-App | a routine added, given an exercise, started | 1,189 and its packages |
| WaterMe | a plant added, then watered | 4,703 |
| QuranMajeed | a sura and verses chosen, the quiz's page made | 3,349 |
| SwiftUI-Pokedex | a name searched, its page opened | 379 |
| VocabVerse | a category and a word added, the word's card turned | 2,699 |
| TinniPal | a sound played, a timer set | 1,166 |
| Allium | a note written and found in the list | 1,107 |
| AuraBrowser | an address typed, its page shown, bookmarked | 3,900 |
| scoreboard | points counted for both sides, a new set | 249 |
| rick-and-morty-a-swiftUI-app | the list filtered, a character's page opened | 4,497 |

- **Standing in, in this order**, only for one that iOS's side cannot build or run: SDNotes, metro-mate-ios, MemoTest-ADA.
- **Passed over**: libraries, samples, course work and tools for makers, as before; over 30,000 lines (ondevice-core, kudos-ao3-reader, UPCPocket-iOS, FitTracker2, iOSApps); iOS 26 or later (Almost, LearnHub, Film-Camera-IOS, casita, driveverse, glass-lab); no Xcode project (SwiftUI-iTunes-App, Freeplay, supernote-viewer, airlift, VaultPonyIOS, fmhy-ios, MacRemote); a server, a key, a computer or a device of one's own
  (iDine, Inkly, comics-info, gitlab-viewer, Throne-iOS, ios-cinewatch, AIChatBot, lingpaozhikong-ios, VibeBean, MetraPal and the many that drive a terminal or a coding agent); Mugen_Reader_V2, which goes around paid content. Specto and photoswipe-ios are nothing without a microphone and a library of photos, which the simulator lacks or fills with Apple's.
- **What may weigh on the score.** AuraBrowser is a web browser, and there is no web engine here: it is likely to fail its task, and was kept because the order gave it. WaterMe holds a watch's app. SwiftUI-Pokedex and rick-and-morty show what a public service sends. TinniPal's button never stops bouncing, so its place is of the moment.
- **Few as they are**: scoreboard (249 lines) and SwiftUI-Pokedex (379) are small, easier than the seventh ten's smallest.
- **Their screens** are in `screens.json`, `"unseen": 8`.

### The score, with nothing fixed: 1 of 10

iOS's side is run [52068125286](https://github.com/Scorbutics/motu/actions/runs/52068125286) (one Mac of the two; the second had not ended). Twelve of the thirteen build there. Gym-Routine-Tracker-Plus does not (its package TrackerUI names a type the compiler finds twice), so SDNotes, first in line, stands in. The fork is at `6c76f23c`.

| App | Layout | Nothing missing | Main task | Slowest tap | Passes |
| --- | --- | --- | --- | --- | --- |
| SDNotes (standing in) | 6 of 6 | yes | yes: a note written, kept, opened | 0.94 s | **yes** |
| scoreboard | 20 of 20 | no: the table-tennis figure | yes | 0.10 s | no |
| SwiftUI-Pokedex | 41 of 42 | yes | yes | **17.8 s** | no |
| TinniPal | 48 of 54 (89 %) | no: six pictures | no: the timer has no wheel | 0.55 s | no |
| WaterMe | 27 of 32 (84 %) | no: a form's label pictures | no: a plant's tap is lost, so it is never watered | 1.14 s | no |
| rick-and-morty-a-swiftUI-app | 16 of 18, of error pages | no | no: the service refuses us | 0.44 s | no |
| AuraBrowser | — | — | stops at launch (`WKContentRuleListStore`) | — | no |
| Allium, VocabVerse, QuranMajeed | — | — | do not compile (4, 13 and 87 errors) | — | no |

- **SDNotes passes with two reservations.** No main task had been written for the ones standing in, so its was chosen afterwards. And its Edit button does nothing here: what a pushed page shows does not follow the state of the page that pushed it.
- **Two fail for one cause: every row of a list or a stack is made at once.** Pokedex makes 1,025 cells (and fetches 1,025 pictures, 258 MB) before it answers. rick-and-morty asks for another page of characters each time its last row appears; all of them "appear", it asks for page after page, and the service answers 429. scoreboard fails for a single symbol.
- **Eight rounds, 77 unseen apps, five that pass.** This round is no better than the last (2 of 10); 7 of 10 compile, the most so far, for apps that are smaller too. "Good enough" (8 of 10, twice in a row) is far.

### Then the long lists and grids (fork `d1aea04f`)

What iOS makes was asked first: motu's own page `Lazies` (run [52074881285](https://github.com/Scorbutics/motu/actions/runs/52074881285)). A list makes the rows that show; a lazy stack or grid, those and a screen more. Now so does Linux.

| App | Before | After | Passes |
| --- | --- | --- | --- |
| SwiftUI-Pokedex | 12 to 18 s a tap | 0.7 s a tap, 0.8 s typing, 1.1 s opening a page; **3.2 s to open the search** | no: the search |
| rick-and-morty-a-swiftUI-app | refused by its service, error pages | its lists show, 50 of 54 elements (93 %), filter and page work, 0.8 s at most | no: the "eyes" picture is missing, and the tab bar is not the app's dark one |

- **Neither passes yet**, so this ten is still at 1. What was mended is one cause in each.
- **The search is another cause, not the list.** Opening it has the engine work out every cell on the page again; the cells are not made anew. It weighs on any page with much on it. (Why, and mended: next.)
- **Not as on iOS yet:** a row once made stays (there it disappears when scrolled away, and appears again), and going far down makes the rows between.
- **Nothing else moved:** the corpus, held out and iPad are unchanged; the fourteen earlier apps are at 567 of 581 elements.

### Then the slow redraw, and the small causes in the closest apps

Mended after they were seen, so none of this counts towards "good enough": the unseen score stays 1 of 10.

| App | Layout | Nothing missing | Main task | Slowest tap | Would pass |
| --- | --- | --- | --- | --- | --- |
| SDNotes | 6 of 6 | yes | yes, and its Edit button works | 0.94 → 0.33 s | yes |
| scoreboard | 22 of 22 | yes | yes | 0.09 s | yes |
| SwiftUI-Pokedex | 41 of 42 | yes | yes | 3.2 → 0.39 s | yes |
| rick-and-morty-a-swiftUI-app | 50 of 54 (93 %) | yes | yes | 0.8 → 0.33 s | yes |
| TinniPal | 53 of 56 (95 %) | yes | yes: a timer set on its wheels, counting down | 0.81 s | yes |
| WaterMe | **27 of 32 (84 %)** | yes | yes: a plant added, opened, watered | 1.4 → 0.57 s | **no, by the measure** |

- **WaterMe's five are read aloud differently, not placed differently**: a section's header made of a picture and a text is one element here, two on iOS, and its switch is paired with another. In the pictures everything is in its place. The measure is kept as it is.
- **The slow redraw.** A geometry reader or a layout ran again whenever anything above it was touched, whether what it reads had changed or not; with 1,025 cells on the page, 2.6 s. Now it runs when what it reads changes.
- **Drawing was the other half, in every app**: how much of each pixel an outline covers was worked out number by number, for whole-screen rectangles too. The same values are now made a row at a time, and a clip of whole pixels is a plain rectangle: 0.2 to 0.9 s less a tap.
- **What was asked of iOS**: motu's own page `Smalls`, run [52091484155](https://github.com/Scorbutics/motu/actions/runs/52091484155) (one Mac of the two). Each of seven nestings of taps, long presses and buttons goes to the same gesture on both sides (a tap around a long press was lost here); a page pushed follows the page that pushed it; tab bars coloured through UIKit; popovers kept on an iPhone; a countdown's wheels.
- **`#selector` did nothing here**: notifications, timers, targets and display links set up with one never fired. The surveyed apps have some 5,000. They now do; UIKit's gesture recognizers still do not.
- **A finger found what a direct action hid.** Taps now touch the middle of a button, as XCTest does. One earlier app then lost its alert's keyboard (github-contributions-ios): several turns of the run loop between two frames counted as one frame's updates, and the last was dropped. What changes between frames now waits for the next one.
- **The fourteen earlier apps** stay at 567 of 581 within 4 points (550 within 1.5, from 548); the corpus, held out and iPad are unchanged.
- **203 more SF Symbols have a stand-in** and names iOS does not know give no picture, as there. The stand-ins are other drawings than Apple's: scoreboard's table-tennis player, TinniPal's gauge and bird do not look the same.
- **Not as on iOS, and known from `Smalls`**: a page whose link is deleted while it shows stays up here; iOS goes back. Told apart from a row merely scrolled away, which must not do it, it needs more than these small mends.
- **Not measured**: that a tap anywhere across a wheel's column chooses that row, and popovers at a view's side.

## A ninth ten, unseen (chosen 2026-12-27)

**Written before any of them was run, on iOS or on Linux.** Only descriptions, sizes, projects and sources were read. The bar is the one of the eighth ten, speed included. In the order of the SHA-256 of their names, within each list:

1. what was left of the second list (5 to 9 stars, its 389th to its 457th), **now used up**: four;
2. `swiftui` with `ios-app` or `iphone`, 10 to 400 stars, used up: two;
3. `swiftui` with `swift`, 20 to 29 stars: one;
4. `swiftui` with `swiftdata` or `coredata`, 5 to 400 stars: three.

| App | Its main task, chosen beforehand | Lines |
| --- | --- | --- |
| Flinky | a list made, a link added to it, its QR code shown | 14,093 |
| FileManager | a folder made, a text file written in it and read back | 4,395 |
| YorkNotify | a notification written and set for later, found in the list | 3,610 |
| battery-drain-detective | an activity chosen, started, ended, found among the recorded ones | 6,816 |
| wordleclone | two words tried, their letters coloured, the statistics opened | 1,085 |
| authenticator | an account added by its key, its code shown | 1,676 |
| 2048-Game | tiles pushed four ways, a move undone, a new game | 10,308 |
| inneal | a chat made with a character, a message written in it and sent | 4,642 |
| Crypro | a coin found by its name, its page opened, some of it put in the portfolio | 3,973 |
| CollegeCGPAios | a year, a semester and a course added, the average worked out | 1,946 |

- **Standing in, in this order**, only for one that iOS's side cannot build or run: BodyProgress (a workout, an exercise and a set added; 5,538 lines), peakfit (an exercise and a set of it added; 2,949).
- **Passed over**: libraries, samples, lessons, designs with nothing behind them (wakanda, Foody, SaaSDashboard, walletui, amazing-recipes) and Mac apps; over 30,000 lines (NetMonitor, winston, Cisum, PotatoGame, Memory); iOS 26 or later (BeatTime, Bloom, MemoNotes, pulse, iqama, ios-archivebox); a key, an account or a server of one's own (NewsApp, AHUer, WordsFactory, GymGrind, TweetNest, NutriScan, ElevenSpeak, Life-USTC, Recall, Luna, Tuneder, Echo-iOS, and ShoB, whose stores need an iCloud account); a service that is gone (Cavy). SimpleScanner, dualcam-studio and StylePort are nothing without a camera or photos, PeerDrop without another phone, Velik and CruiseControl without a phone that moves.
- **What may weigh on the score.** Crypro shows live prices and inneal answers from a public service: what they send differs from one minute to the next. 2048-Game's first tiles and wordleclone's word are drawn at random. YorkNotify asks to send notifications as it opens: iOS puts its question over the first screen. inneal's answer is not part of its task, which ends when the message is sent.
- **Not all small this time**: five are over 4,000 lines, and none is under 1,000.
- **Their screens** are in `screens.json`, `"unseen": 9`.

### The score, with nothing fixed: 1 of 8

iOS's side is runs [52130954732](https://github.com/Scorbutics/motu/actions/runs/52130954732) (newest Xcode) and [52137570800](https://github.com/Scorbutics/motu/actions/runs/52137570800) (the pinned 16.4, for four the newest refuses); each from one Mac of the two. **Four of the ten do not build there with either**: Flinky (a package of its own), authenticator (its package SwiftOTP), inneal (its own sources), CollegeCGPAios (its project names a file it does not hold; tried with the newest only). Only two stood in line, and both came in, so eight apps are scored and two places stay empty. The fork is at `9044447b`.

| App | Layout | Nothing missing | Main task | Slowest tap | Passes |
| --- | --- | --- | --- | --- | --- |
| 2048-Game | 43 of 44 | yes | yes: pushed four ways, undone, a new game | 0.72 s | **yes** |
| YorkNotify | 66 of 66 | no: one picture of "What's New?" | yes | 0.34 s | no |
| battery-drain-detective | 107 of 110 | no: "Charging", "Bluetooth", a thermometer, a chart, a top bar button | yes | 0.41 s | no |
| wordleclone | 110 of 112 | yes | no: every word is refused | 0.37 s | no |
| peakfit (standing in) | 22 of 27 (81 %) | no: today is not marked, the week is another | no: the exercise chosen is not in the list | 0.35 s | no |
| Crypro | 0 of 35 | no: names and numbers | no: a coin's page does not open | 0.30 s | no |
| FileManager | — | — | does not compile (3 errors) | — | no |
| BodyProgress (standing in) | — | — | does not compile (29 errors, most of Core Data) | — | no |

- **2048-Game passes with two reservations.** Its tiles are drawn at random and are left out of the measure (with them, paired in reading order, it is 63 of 74). "Find 2048." is a slanted serif on iOS and a plain face here: not missing, but not the same.
- **Not known on iOS**: whether the simulator's dictionary takes wordleclone's words, and whether peakfit keeps the exercise there. Neither task was played on it.
- **Two are a few symbols away.** YorkNotify lacks one picture and nothing else; battery-drain-detective lacks only pictures.
- **Speed fails nobody**, for the first time: 0.72 s is the slowest tap of all.
- **Nine rounds, 85 unseen apps, six that pass.** "Good enough" (8 of 10, twice in a row) is still far, and this round is not better than the last one by its score. By its measures it is nearer: of the six that run, four have over 97 % of their elements in place.
- **Only the tools were mended**, not the renderer nor the stubs: projects whose compile conditions are a list, a project folder without its file, an app whose name begins with a digit, and a finger that drags. FileManager's project, which xcodegen makes, was written by hand for Linux.

### Then the small causes, one by one

**These apps are no longer unseen: the score of the ninth ten stays 1 of 8.** The same recordings, and two more of what had not been asked, runs [52140002974](https://github.com/Scorbutics/motu/actions/runs/52140002974) and [52146797938](https://github.com/Scorbutics/motu/actions/runs/52146797938) (one Mac of the two each).

| App | Layout before | Layout now | Main task now | What is left |
| --- | --- | --- | --- | --- |
| peakfit | 22 of 27 | **162 of 162** (18 screens, the task's among them) | yes, screen for screen as iOS | — |
| wordleclone | 110 of 112 | **112 of 112** | plays as on iOS's simulator | see below |
| YorkNotify | 66 of 66 | 64 of 64, the picture shown | yes | — (its greeting follows the hour) |
| battery-drain-detective | 107 of 110 | 108 of 110 | yes | the battery's level, the network's name |
| FileManager | did not compile | **50 of 50** | yes: a folder, a text file in it, read back | — |
| Crypro | 0 of 35 | 126 of 134 | **no, at its last step**: a coin found, its page opened, an amount entered; then Save leaves the sheet open, and its Close no longer closes it | that; the 8 are of a screen iOS's recording did not reach |

- **wordleclone was marked down wrongly.** It "refused every word" here; played on iOS's simulator, it refuses CRANE too: there is no dictionary there either. What a telephone does is not known. The table above is left as it was written.
- **Crypro's squeezed page was a fault of the port, new in this work**: the change of the eighth ten to how a stack places what is behind it made a page's column as low as could be. No test and no app of the corpus had that shape; a test has now.
- **What had been wrong, by how general it is:**
    - `.mask` was not applied at all; a shadow was cast by a group as one shape, not by each thing on what is under it;
    - a default button in a list's row answers a finger anywhere in the row, not on its words only (this, not SwiftData, lost peakfit's exercise);
    - a row offers what it holds its own height; a scroll view in one fills it;
    - a character wider than its room left an empty line under it;
    - an empty text is 0 by 14, whatever its font;
    - a menu picker beside other things in a row is a button of its own;
    - a list keeps showing the row it was scrolled to when others are added before it (peakfit's week);
    - a low sheet over the keyboard, and the field scrolled for before the sheet had grown;
    - the primary action comes last in a bar; a bar button's menu hangs 8 from the window's edge;
    - Linux's `NumberFormatter` ignores the number of decimals of a currency;
    - `ShareLink` of several items, `NSURL` in Quick Look, Core Text's visible range, and two assets of one name.
- **24 more SF Symbols have a stand-in**, ten drawn here. They stay other drawings than Apple's.
- **Checked on the final code**: the fork's 1,668 tests (the three known failures only), motu's own, the corpus, held out and iPad unchanged, the fourteen earlier apps at 567 of 581 within 4 points as before (548 within 1.5, from 550: dime's two buttons follow the width of the hour shown).
- **Not mended**: Crypro's sheet after Save (sixteen small copies of what it does all close: the cause is not known); 2048-Game's slanted serif, BodyProgress's Core Data expressions, a text of one space (4⅔ wide on iOS, nothing here).

## What stops the most apps (2026-12-27)

**The question changed.** Nine rounds of ten unseen apps gave 6 passes in 85, and each round's faults were mostly its own. From here on the apps are
taken all together, and what is mended first is what most of them use.

- **The apps**: 351 open-source apps surveyed, from the lists above. The three held out are not among them.
- **The boundary, stated beforehand**: an ordinary SwiftUI app. It has a SwiftUI `App`; it does not import a framework of special hardware
  or another system (ARKit, RealityKit, SceneKit, SpriteKit, Metal, Core Bluetooth, HealthKit, Vision, Core ML, CarPlay, Family Controls… the whole list is
  31 names); and at most 15 % of its files subclass UIKit's views and controllers. That leaves **220 of the 351** (77 start from UIKit, 52
  need the hardware, 1 is mostly UIKit). An app that cannot be built from its public sources (keys left out, a compiled library) still counts, as a failure.
- **Five parts, reported apart**: it compiles; it opens; its layout; its pictures; its main task.

### What the apps use and this port did silently wrong

Counted over the 707 surveyed or listed apps whose sources are here. A control that draws and does nothing passes a type-check and every picture of a first
screen, so none of the earlier rounds ranked these.

| What | Apps | Now |
| --- | --- | --- |
| the share sheet (`ShareLink`, `UIActivityViewController`) | some 200 | opens; copies, saves, closes |
| `contextMenu` | 163 | a long press opens it |
| `fileImporter` | 121 | opens a browser of the app's documents, or hands over a knob's file; iOS's tab bar and its … are not drawn |
| a long press inside a scroll view | 77 use one | made while the finger is down; it was not before the finger left |
| `@AppStorage` in an `ObservableObject` | 46 | tells the object's views |
| `swipeActions` | 119 | a swipe shows them, a long one does the first |
| `symbolEffect` | 97 | still: only the motion is missing |
| the compact `DatePicker` | 92 | opens its calendar and its wheels |
| `List(selection:)` | 91 | selects |
| symbols in two or three styles, or a palette | 77 and 50 | drawn, where the parts can be told from the drawing |
| `onMove` | 75 | rows move, by their handles or held |
| the photo pickers (`PhotosPicker`, `PHPicker`, `UIImagePicker`) | 72 for the first | open on a knob's photos, or on six drawn here |
| `ColorPicker` | 56 | opens its sheet |
| `badge` | 57 | drawn |

They follow iOS recordings of two probes, `oracle/apps/record/Presses` (runs
[52182320451](https://github.com/Scorbutics/motu/actions/runs/52182320451) and [52184047455](https://github.com/Scorbutics/motu/actions/runs/52184047455)) and
`oracle/apps/record/Paints` ([52186709496](https://github.com/Scorbutics/motu/actions/runs/52186709496)), and `Files` ([52195068758](https://github.com/Scorbutics/motu/actions/runs/52195068758);
the simulator had no file, so how one stands in the browser is not measured), not any app.

### What opening all of them showed

Every ordinary app that compiles was built optimised and opened, and its controls were tapped for some minutes each. What stopped or spoiled the most, all of it general and mended:

| What | Seen in |
| --- | --- |
| a color used as a view kept its first scheme's shade when the window turned dark after the first frame | any app with `preferredColorScheme` |
| the dark shades of lists, controls, menus, alerts, action sheets, the keyboard and the calendar, which were the light ones | every app in the dark |
| an Apple call that may fail stopped the app; it throws now, which the app is ready for | CloudKit, StoreKit, some 560 functions |
| Apple's text constants were all `""`: two as keys of one dictionary stopped the app, and all notifications had one name | some 2,500 constants |
| `UIImage(named:)` had no size, and was there for a picture the app does not have | ConcentricOnboarding |
| a UIKit controller was never told it had appeared: an app that starts there never navigated | 12 apps define it |
| more than five tabs, a sheet of several views, where a menu opens | Spiral, CompositionalList and others |
| `UIPageViewController` showed nothing (its pages do not turn by a finger yet) | 4 apps |
| live activities stopped the app; they are the app's own now, and no lock screen shows them | 2 apps |

They follow motu's Rooms ([52219247254](https://github.com/Scorbutics/motu/actions/runs/52219247254)), Night (every common control in a dark window) and Places (sixteen menus; both [52224904988](https://github.com/Scorbutics/motu/actions/runs/52224904988)).
**Dark mode was the gap that neither the corpus nor the probes had**: both look at light pages, so no number above moved when it was mended.

### The five parts (2026-12-28)

| Part | Result |
| --- | --- |
| It compiles | **138 of 220** ordinary apps (63 %) |
| It opens | **129 of the 133** that were built, so 59 % of the 220. Not: two stop for want of something of their own (a signed-in iCloud, generated content), one's test app wants an environment variable, one is a UIKit storyboard |
| Its layout | not measured on these: only a recording on iOS says, and these have none. The recorded apps' last figure (567 of 581 items within 4 points) was not taken again after this round |
| Its pictures | looked at by one pair of eyes, first two screens, without iOS beside them: most look right. Seen and left: maps are blank, 55 symbols of 1,491 are missing (3 % of their uses), a symbol effect does not move |
| Its main task | not measured. Two crashes were met while tapping some 500 screens: one an app's own demonstration of crashes, one a list of a million rows |

One second for a tap: 11 of the 133 have one slower (SwiftUI-Data-Visualization's time series, 9.4 s, is the worst).

**What is left has no shared cause.** 24 more apps are within five errors of compiling, and hardly two of them for the same reason. From here one mend is one app.

## Twenty that open, beside iOS (chosen 2026-12-28)

**Written before any was seen on iOS, and nothing is mended before the score.** They are drawn from the 133 that open here, so this says how an app that opens fares, not how any app does. Of those, 66 have three screens or more within a tapping robot's reach; taken in the order of the SHA-256 of their names, less those whose task needs an account, a live server, a camera or a wearable (CameraModule, ChatUI, social-network, VRChatTracker, pekis, CoffApp, pulse, threads_swiftui, claude-island, crustacean, covid19). The first twenty count; three stand in for any that iOS's side cannot build. The steps were tried on Linux first, for spelling only.
**About half are a library's demonstration, not a product**: that is what ordinary open SwiftUI projects that compile are, and it makes the task small.

| App | Its main task |
| --- | --- |
| Lively | A Live Photo made of the sample: Try sample, then its editor |
| BaseNavigationStack | Push, pop to root, a sheet with its own stack |
| intentflow-ios | Sign in, pay |
| SBAppPortfolio | The settings, and the catalog of apps from each of the three rows |
| MyCardBook | Add a card, see its credits |
| chem_aware_mobile | Search a compound |
| SwiftUI-Data-Visualization | Each kind of chart, and back |
| RedeemDeck | Add an app to keep codes of |
| AwesomeNavigation | Push and pop views |
| plantly-ios-app | Past the welcome, find a plant and read about it |
| memorize21 | Choose a theme, turn cards (they are shuffled: their places are compared, their faces not) |
| swiftui-hooks-form | Fill the form in and submit it |
| SwiftUI-Animation-Masterclass | Open the demonstrations and set them going |
| SwiftUI-UrlaunchedChristmasGift | Choose a gift and unwrap it |
| RoutingManager | Open a document, its history, and the columns |
| Voyager | Push, a sheet, a full screen, a link |
| grid-compositional-layout | Open each layout, and back |
| sfsymbols | Find a symbol and open it |
| Factory | Change the name, then the linked page |
| SwiftTheming | Turn the theme and its appearance |
| SwiftCurrent (reserve) | Through the welcome, then the profile's sign-in |
| TabBarUIAction (reserve) | The bar's tabs and its middle action |
| ScrollViewSectionKit (reserve) | Open each style |

### Scored before anything was mended (iOS: [run 52244870549](https://github.com/Scorbutics/motu/actions/runs/52244870549) and, for the last seven and two reserves, [run 52254263390](https://github.com/Scorbutics/motu/actions/runs/52254263390))

Every one of the twenty was built and recorded on iOS, so the reserves count for nothing here. The bar is the one agreed: 90 % of what matches within 4 points of iOS, nothing missing by eye, the main task done, about a second a tap.

| App | Within 4 points | What fails | Bar |
| --- | --- | --- | --- |
| BaseNavigationStack | 90/90 | | met |
| Lively | 38/38 | The sample's video cannot be made, nor its picture shown: the task fails | no |
| intentflow-ios | 50/51 | One row has no icon (`flowchart`) | no |
| SBAppPortfolio | 78/80 | | met |
| MyCardBook | 104/116 (89 %) | "No Credits Found" where iOS lists the card's credits: the task fails | no |
| chem_aware_mobile | 14/14 | (Helvetica Neue's medium weight is drawn regular) | met |
| SwiftUI-Data-Visualization | 60/65 | The axes' numbers and grids differ; one page takes 9 s | no |
| RedeemDeck | 61/65 | | met |
| AwesomeNavigation | 42/42 | | met |
| plantly-ios-app | 192/195 | One tap takes 2.1 s; its row of tips starts one further | no |
| memorize21 | 57/59 (the shuffled faces left out) | The game starts again when a card is turned | no |
| swiftui-hooks-form | 64/87 (74 %) | Rows of a field and its error are too high. (What iOS's robot typed went to other fields than here, so its screens part after the third) | no |
| SwiftUI-Animation-Masterclass | 100/100 | One row has no icon (`rectangle.bottomhalf.filled`) | no |
| SwiftUI-UrlaunchedChristmasGift | 4/5 (80 %) | The confetti (a `CAEmitterLayer`) is not there | no |
| RoutingManager | 82/85 | A warning sign is missing from one page | no |
| Voyager | 59/61 | The app's own link does not open its page | no |
| grid-compositional-layout | 48/48 | None of the 99 pictures is there | no |
| sfsymbols | 4/52 | iOS hides the search field, so its robot never searched: the screens are not of the same steps | not known |
| Factory | 5/81 (6 %) | A random identifier wraps to a line more and pushes the page down 22 points | no |
| SwiftTheming | 23/23 | (Its font is iOS's alone) | met |

**6 of 20 met the bar; 15 of 20 had their layout right.** The layout is mostly there, and what is missing decides: a picture, an icon, a page that stays empty.

### After the shared causes were mended (2026-12-28)

These twenty chose what was mended, so their second score says what the mending did and not how an unseen app fares: **the first score is the one to go by.**

| App | Within 4 points | What still fails | Bar |
| --- | --- | --- | --- |
| BaseNavigationStack, AwesomeNavigation, SwiftTheming, chem_aware_mobile, RedeemDeck, SBAppPortfolio | all but 2 of 314 | | still met |
| intentflow-ios | 50/51 | (its row's icon is a drawing of ours) | met |
| MyCardBook | 157/157 | | met |
| memorize21 | 65/65 beside the shuffled faces | (a picture taken here is of the animations' end, so its countdown shows none) | met |
| SwiftUI-Animation-Masterclass | 100/100 | | met |
| RoutingManager | 101/101 | | met |
| Voyager | 66/67 | | met |
| grid-compositional-layout | 147/147, pictures and all | | met |
| Factory | 81/81 | Its identifier is random: the page is right when it takes as many lines as iOS's did | met |
| SwiftUI-Data-Visualization | 64/65 | One page takes 3.4 s: the app works 100,000 readings out again, 3 s of it | no |
| plantly-ios-app | 192/195 | One tap takes 2.2 s, in drawing; the row of tips starts one further | no |
| swiftui-hooks-form | 74/87 (85 %) | iOS moves the focus and clears other errors where this does not | no |
| Lively | 38/38 | The sample's video | no |
| SwiftUI-UrlaunchedChristmasGift | 4/5 | The confetti | no |
| sfsymbols | not known | Not searched on iOS; some of its 5,296 icons have no drawing here, and iOS hyphenates its names | not known |

**14 of 20.** Every other tap measured takes less than 0.8 s, on an optimised build.

What was shared, widest first: every axis of `Charts` (its steps, grids, names and thirds of a point, measured on two pages of `Twenty`); words that agree with their number and addresses that are links in a `Text`; where a line ends within a word; a tab whose page was made before it was shown; what is asked of a scroll view's several views; the rows of a form; an app's own property lists, which `launch.mjs` left out; an app's own links; masks and turns in space; icons.
Known and left: iOS hyphenates a long word in a narrow column (a dictionary's work, seen in one app); UIKit pages laid out by constraints are blank (SwiftCurrent, a reserve); `CAEmitterLayer`; a video made by the app.

Nothing that was right is lost: the corpus is unchanged (1361 of 1652 cases at the layout stage, held out 166 of 275), and the fourteen apps recorded before have 565 of 581 items within 4 points, 567 when their clock says the same hour.

## Twenty more that open, beside iOS (chosen 2026-12-28)

Do the shared fixes above carry over? The same rule: apps of the two walks that open here with three screens or more, in the order of the SHA-256 of their names, the first twenty whose main task can be done alone. No fix was made for any of them, though their first two screens were seen here in the survey. They all open already, so this says nothing of apps that do not compile (37 % of the ordinary ones) or do not open.
Left out for what they need: a live server (SwiftUISampleApp, Cuisine, nuk-unofficial-app, grok-build-ios, my-comics-app, MakeItSo), a printer (plastic), an Xcode newer than the runner's (FanPicker).
Their steps were tried here first and mended where the step was wrong, before any iOS picture was seen. One step is known to fail here and is kept: the back button under SwiftUIGraphs' long title does nothing.
The bar is the same: 90 % of the matched items within 4 points, nothing missing to the eye, the main task done, about a second a tap. Scored before anything is mended.

| App | Its main task |
| --- | --- |
| swiftui-tab-bar | The custom bar's tabs, and the bar shown and hidden |
| swiftui-new-metal-shaders | Open the shaders, and back |
| Inpenso | Add an expense, see it listed |
| sudoku_swiftui | Open an easy puzzle and fill a square |
| BlurTransition | Show the blurred card and close it |
| Tesla_Clone_Swiftui | The car, its controls, its climate |
| QRcoder | Make a QR code of a text |
| Contact | Edit the contact and save it |
| SSDateTimePicker | Pick a date and a time |
| MuscleMap | Choose a muscle |
| Spiral | Each kind of spiral |
| Xpendi | Sort the payments, remove one |
| SwiftUI-Kit | Open the catalogue's pages |
| SwiftyChat | Look at a chat and its themes |
| Lode | Past the welcome, add a course |
| Finance-for-teens | Read a lesson, update the savings |
| AdvancedList | The list's four states |
| SwiftUIGraphs | Open each kind of graph |
| LiquidGlassTabBars | The bar's tabs and its styles |
| Prism | Open the showcases and a template |
| SwiftUITabPager (reserve) | Turn a pager's pages by its tabs |
| LifeProgress (reserve) | Say one's birthday, see the life |
| SwiftUI-ToDos-App (reserve) | Make a list and a reminder in it |
| CBPinEntryView (reserve) | Type a code, and clear it |

### Scored before anything was mended (iOS: [run 52295524309](https://github.com/Scorbutics/motu/actions/runs/52295524309))

**9 of the 19 that can be compared meet the bar at first sight, against 6 of 20 the last time.** Fourteen place 90 % or more of what matches within 4 points; what stops the others is a detail each, not one shared cause. Nineteen and twenty apps are few: this is an improvement, not a measure of how large a one.

Four of the twenty did not build for iOS there: BlurTransition (names a newer Xcode's), Lode (its asset catalog), Tesla_Clone_Swiftui (a package fetched over SSH), swiftui-new-metal-shaders (no such scheme). The four reserves take their places. Of the speeds, all but the shaders' first page (3.3 s) are about a second or less.

| App | Within 4 points | What fails (or is seen, in brackets) | Bar |
| --- | --- | --- | --- |
| Contact | 51/51 | | met |
| Finance-for-teens | 84/84 | (The profile's figure is another drawing; opening takes 1.3 s) | met |
| Inpenso | 122/132 on the six steps both sides reached | (A category's name is broken without its hyphen. On iOS the robot typed on the keyboard over the Save button, so the last four steps are not compared; here the expense is saved, listed and charted) | met |
| LiquidGlassTabBars | 106/115 | (Apple's logo, which cannot be drawn here) | met |
| MuscleMap | 47/47 | (Two tabs' icons are other drawings. On iOS the robot's touch missed the muscle; here it is chosen) | met |
| SSDateTimePicker | 272/272 | | met |
| Xpendi | 36/37 | | met |
| SwiftUITabPager (reserve) | 118/120 | | met |
| CBPinEntryView (reserve) | 60/60 | (A stepper at its least has its minus as dark as its plus) | met |
| AdvancedList | every one, on the steps whose rows are not random | A long row beside an icon is cut much shorter than on iOS | no |
| Spiral | 132/138 | A tab has no icon (`t.circle.fill`); "Points: 0" where iOS counts 39 | no |
| SwiftyChat | 59/60 | "Dec 28, 2026 at" where iOS says "Today at"; the map is blank | no |
| swiftui-tab-bar | 120/130 | The bar's picture is not drawn: grey for orange | no |
| SwiftUI-ToDos-App (reserve) | 36/37 | A choice's icons are small, and the last (`exclamationmark.3`) is not there | no |
| LifeProgress (reserve) | 16/16 | Done closes the sheet, but the life never shows: the task fails | no |
| Prism | 31/35 | Pages have a large title where iOS has a small one | no |
| QRcoder | 17/24 | The placeholder comes back in what is typed, and Return does not close the keyboard: the task fails | no |
| SwiftUI-Kit | 92/136 (67 %) | A row's height by its icon (`textformat`), and a circle too small, move what is under them | no |
| SwiftUIGraphs | 19/21, one page of nine | The back button under a long title does nothing | no |
| sudoku_swiftui | not compared | iOS shows its Game Center sign-in over every step | not scored |

### After the faults were mended (same iOS run)

**15 of the 19 meet the bar once mended; 9 of 19, above, stays the score that says how an unseen app fares.** The corpus beside iOS is unchanged on every count, held out included.

| App | Within 4 points | What was mended, or is left | Bar |
| --- | --- | --- | --- |
| QRcoder | 27/27 | What is typed goes into the text as the app has changed it | met |
| Prism | 35/35 | A page pushed from one with no title has its own in the bar | met |
| Spiral | 133/139 | A count set as the page is worked out shows; letters in circles are drawn | met |
| swiftui-tab-bar | 125/130 | A photo stored on its side is turned, and masked by a material (left: its shadow's corners are square) | met |
| SwiftUI-ToDos-App | 36/37 | A choice's symbols are the size of the text around it (left: a row with its own insets is 57 high for 44; it was 50) | met |
| AdvancedList | every one, on the steps whose rows are not random | A row's long text leaves what is beside it its width | met |
| SwiftyChat | 59/60 | "Today at"; left: the map is blank | no |
| LifeProgress | 16/25 | The life shows after Done; left: that page is 5.7 points higher than on iOS | no |
| SwiftUI-Kit | 96/136 | The circle has its size; left: a row's height by its icon (`textformat`) | no |
| SwiftUIGraphs | 100/145, all nine pages | A tap on a back button of a chevron alone is its own, not the back swipe's; left: a list 370 wide keeps 16 points at its sides for 20 | no |

### Looking for faults without iOS

`oracle/apps/sweep.mjs` walks every app built, reads what the others ask for, and ranks what goes wrong by how many apps it touches. It says that something is wrong, not how it should look: iOS says that.

### cronica, with films in it (2026-12-29)

Its films had never been seen here: they need a key of The Movie Database. Its own UI tests launch it with films of its
own (`-ui-testing --mock-data`), so `launch.mjs` passes an app launch arguments (`MOTU_APP_ARGUMENTS`), and nothing of it is changed.

**The main task works**: a film is searched for, opened, added, marked as watched and removed from what is left to watch.
Beside iOS on the six screens recorded without films (run 51463261083): 57 of 63 pairs within 1.5 points, by eye alike but
for some stand-in symbols. **The screens with films are not compared with iOS yet**; Discover asks for the real key even so.

| Seen | Mended, for any app |
| --- | --- |
| It no longer built: `#if canImport(EventKit)` was false until EventKit had once been built | What motu gives counts as there, built or not |
| A page of photographs took 350 ms to draw, each time | 110 to 130 ms, the same to the pixel: a large shadow is blurred once and kept (14 ms, then 1), and a page wholly covered by another is not drawn, as on iOS |
| A picture made from data was read aloud by its file's path | It has no name, and says none |

## The finish line (2026-12-29)

Agreed with the project's owner: **80 % of ordinary unseen apps compile, and 70 % of the unseen ones that open meet the bar
untouched** (90 % within 4 points, nothing missing by eye, the main task done, a second at most for a tap). Now: 63 % (138 of
220) and 47 % (9 of 19). It is measured on apps nothing was fixed for, and never on those it was fixed for.

**The 63 % is not such a figure**: those 220 were surveyed more than once and mended for in between. The unseen one is below.

### The faulty apps of the sweep

Eleven of the 127 that the sweep opened were said faulty. **Six were not our fault**: one stops without its own test's argument, one opens
a signed-in iCloud's folder without asking whether there is one, two have buttons that do nothing, one shows no text at all, one worked. The
sweep now says "blank" only of a small picture, and an app's target is the one that makes its window in Swift. Of the others:

| App | Was | Now |
| --- | --- | --- |
| swiftui-lazycollectionview | a million items: no answer in 40 s | 77 ms: who asks for a random number is looked up once |
| Welcome-Sheet | "Show sheet" did nothing: a controller held in a page's background presents | over the window's root, as UIKit takes it up |
| SwiftUI-Data-Visualization | 2.9 s to open its time series | 1.0 s: the same curve, outline and bounds are worked out once while the page slides in |
| crustacean, CVAG | said slow | 0.3 s and 0.7 to 0.9 s alone: slow only beside others |

### Cronica with films

Compared with run 52423495380 (its later steps found nothing there: they are recorded again). Mended: no "Home" beside the back button of a
page whose bar holds an empty item in its middle; 20 points too much under a row of cards whose tallest is not yet seen.
**The tool flung where iOS does not**: `launch.mjs` never acknowledged a live frame, so the host stopped drawing and its clock with it; a finger's
rest before it lifted was no time at all. It does now, and a touch happens when it comes, not at the last frame. Left: iOS moves 390.7 for
a finger's 400 there.

Beside its second recording (run 52427408436, 27 screens): 308 pairs, the two alike by eye. Mended since: the keyboard stayed up
after a search result was opened. Left on Linux: the bar's share and more buttons are 3 to 11 points off; some stand-in symbols; "Create a List" on
one line where iOS has two; the film's rating row is not read aloud.

### What stops an unseen app compiling (2026-12-29)

| Apps | Before anything was mended for them | Now, seen |
| --- | --- | --- |
| 49 ordinary ones, never seen | **15 (31 %)** | 32 (65 %) |
| 24 fresh ones after that | **13 (54 %)**; two of them are Mac apps | 16 |
| 185 surveyed before | | 127 (69 %) |
| **56 more, never seen** (all that were left of the walk, 235 names) | **25 (45 %)** | nothing mended yet |

The right-hand column is of apps this was mended for: 175 of 258 (68 %). About 20 of those that fail cannot be built from their checkout
on a Mac either (a key, a model or a file left out) or are Mac apps.

**The unseen figure is 45 % of the largest batch (25 of 48, 52 %, without those 8), against 80 % agreed**: 31 %, 54 % and 45 % over 129 apps say that mending what earlier
apps lack does not yet show in the next ones. Why the 31 fail, by the first thing that stops each:

| Apps | What |
| --- | --- |
| 16 | a library it uses asks for something small that is not here: SwiftUIX, ReactorKit, X509, URLImage, Remote Config, AccessibilitySnapshot, ZIPFoundation, CustomDump, Kingfisher's newest, ParseSwift, an OpenAPI generator, Supabase, SwiftMath, Lottie, NIO, Realm's own service |
| 7 | the app itself does: `NetService`, GameplayKit, Firebase twice, `tabViewSidebarHeader`, `Data`'s older names, a private class's overrides |
| 8 | it cannot be built from what is public, or its own example is out of step: keys left out (3), a closed library (3: Google's ads and cast, Facebook, VLC), a C++ library to be built first, a sample older than its library |

None of the 56 has Objective-C of its own; of the 31, one also wants an Objective-C library and two a C one. Of the 25 that compile, all 25
build and open. (First counted 24: the download had left Core Data's models out.) Of those that still fail, a good part cannot be compiled by anybody from
what is public: a missing file or key of the app's own, a closed library (WebRTC, Realm's core, Google Cast), iOS 26's SDK (48 of 528
ordinary apps). A package's macros are compiled and run inside the compiler, with no network.

### Twenty more unseen apps beside iOS (2026-12-29)

All twenty of the 25 that compile whose main task can be done alone, their tasks written down first; the Linux screens were frozen before iOS's were
seen, and nothing was mended for them. iOS: run [52525879179](https://github.com/Scorbutics/motu/actions/runs/52525879179), and [52545438402](https://github.com/Scorbutics/motu/actions/runs/52545438402) for PokemonBattle, Habit and DeveloperSignatureKit. The bar is the same: 90 % of the matched items within 4 points,
nothing missing to the eye, the main task done, a second at most for a tap.

| App | Within 4 points | Seen | Meets the bar |
| --- | --- | --- | --- |
| STDiscreteSlider | 6/6 | alike | **yes** |
| MazeAlgorithms | all that is not chance | each side draws its own maze; "Connec-tions!" is cut with a hyphen there, without here | **yes** |
| Clock | nothing to match | alike | **yes** |
| memory-card-matching-game | all that is not chance | the cards are shuffled | **yes** |
| DunbleNews | 16/16 | 1.4 s to launch; 0.8 s a tap | **yes** |
| video-yfsa1-materials | 11/11 | `kerning` is not drawn: a line is narrower | **yes** |
| SwiftUICustomFonts | 11/11 | alike | **yes** |
| BetterSlider | 12/12 | alike | **yes** |
| zoom-motion-blur | 2/2 | a tap does nothing on either | **yes** |
| ReactiveForm | 30/30 | alike | **yes** |
| SleepTracker | 52/52 | the chart's "Goal" is in the middle, on iOS at its start | **yes** |
| PokemonBattle | 28/28 | alike; the attack's damage is chance | **yes** |
| Habit | 11/11 | alike; its colour is chance | **yes** |
| SwiftUIWebSockets | 7/10 | one button 4.3 points too narrow (a space at its end), three times | no |
| swift-ai-agent-demo | 8/29 | `lineLimit(3...6)` keeps three lines on iOS, one here | no |
| PathMapper | 11/31 | the menu 16 points off. The way is found when the room tapped is one the menu shows (first said not to be: the script had tapped a row hidden under the menu's edge) | no |
| Touchdown-SwiftUI | 0/56 | `UIApplication.windows.first.safeAreaInsets` is nothing here: all is 62 points too high; a lazy grid's section header is laid in a cell | no |
| stebe | 0/44 | has no launch screen, so iOS shows it in an old iPhone's 320 by 480; here the whole screen. `backpack.fill` is not drawn | no |
| swiftui-app-switcher | 26/26 | the switcher crashed here, one time in two; Apple's logo is not drawn, and cannot be | no |
| DeveloperSignatureKit | 28/43 | PencilKit's canvas takes no drawing: nothing is signed; a rounded field is 2 points too high and 12 too wide | no |

**13 of the 20 meet the bar (65 %), against 70 % agreed**; it was 6 of 20, then 9 of 19 (47 %). These
apps are small, and a small app passes more easily.

### The most used libraries (2026-12-29)

Most apps that do not compile stop in a package, and the same ones come back. The 122 iOS libraries the surveyed apps use most
were each compiled alone, by an app that only imports it (left out: what has no source, is for the Mac, or is for tests).

| | Compile |
| --- | --- |
| After the first round of fixes, every Apple module built | 81 of 122 |
| After a second round of missing functions | **94 of 122 (77 %)** |

Among those mended: Alamofire, Kingfisher, Nuke, the Composable Architecture, Supabase, RxSwift, SwiftNIO, Lottie, Charts, SwiftMath. A
library that compiles is not one seen to work: nothing here was run.

The 28 left: four are Objective-C (MJRefresh, AppAuth, ZipArchive, SDWebImageWebPCoder); three are AudioKit's, over
MIDI; SwiftUIX and Chouti change UIKit's methods as they run, which Swift on Linux cannot; WhisperKit wants Core ML's arrays; Textual wants
Foundation's `PresentationIntent`; swift-sodium wants a system library not installed here.

The 56 ordinary unseen apps, compiled again: **29 (52 %), from 25 (45 %)**, none lost. They have been read since, so 45 % stays the
figure for unseen apps. At least two of those left (todohub, Issues) keep a file they need out of their repository, and compile nowhere as they are.

### The seven apps that missed the bar, run again (2026-12-30)

They have been worked on since they were scored: **13 of 20 stays the score of unseen apps**.

| App | Within 4 points, before | Now | |
| --- | --- | --- | --- |
| SwiftUIWebSockets | 70 % | 100 % | meets the bar |
| swift-ai-agent-demo | 27 % | 100 % | meets it; another symbol for `brain.head.profile` |
| PathMapper | 35 % | 94 % | meets it |
| Touchdown-SwiftUI | 0 % | 92 % | meets it |
| swiftui-app-switcher | crashed one time in two | 96 % | meets it, no crash in 9 drags; Apple's logo is left blank |
| DeveloperSignatureKit | layout met | 95 % | **misses**: PencilKit's canvas takes no stroke |
| stebe | 0 % | 0 % | **misses**: without a launch screen iOS shows it in a 320 x 480 window, which ours does not |

Looking at the screens found what the measure had not: a fix made for the agent demo had stretched the keyboard's keys. Mended in the fork (`d0b48809`).

### What others have already made (2026-12-29)

- **OpenSwiftUIProject** tests beside Apple's own frameworks, on a Mac and the simulator; on Linux, its logic alone. No UIKit or other.
- **[QuillUI](https://github.com/Lore-Hex/QuillUI)** (Apache 2.0), for Linux desktops over GTK and Qt: its UIKit has 364 types, ours 1,126; MapKit, Core Data,
  WidgetKit and 40 more it has not. Taken from it, adapted: Core Media's sample and block buffers, `notify`. Worth taking later: its SceneKit
  software renderer (28 of 1,140 apps draw a scene, blank here).
- **[OpenUIKit](https://github.com/Vercantez/openuikit)**: the same aim as ours, another way (an app's Mach-O run by a loader of its own, with the Objective-C runtime). It has no
  licence we found, so none of its code was opened: only its README.

Testing the buffers showed that **every `CMTime` an app made was zero**. Time is now counted as Core Media documents it.

### The fourth unseen batch (2026-12-30)

**Written before any of them was compiled, on iOS or on Linux.** The walks before are used up, so a new search was made (GitHub, Swift, not archived, mostly 5 to 400 stars, by topics
beside `swiftui` and by words of the description): 2,166 found, 888 left with a licence, no fork, under 150 MB and in none of the lists above or searches before. The first 240 in the order of the
SHA-256 of their names; the same sift: 75 are iPhone apps drawn by SwiftUI with a project (46 have no iOS app target, 76 no project, 14 only XcodeGen's, 10 no SwiftUI, 9 are for iOS 26 only, 10 over 30,000 lines), and
by the same boundary **49 are ordinary**:

mdo91/AI-Animation-Demo · gperretta/pomodoro-timer-ios · erikolsson/wordle-clone · SimformSolutionsPvtLtd/SSSwiftUISpinnerButton · nvwalj/ai-memory-reader · iankoex/UnifiedBlurHash · dekapd99/CovStats · maoyama/SyntaxHighlight · ricocrescenzio95/WaterfallGrids · marshallino16/ImageCropper · shameemreza/FastingTracker · iebb/homem · angelosstampoulisgithub/iOSHelloAnimation · turangarusso/Ebay-Redesign · haplollc/Scrubbers · projectnoa/SwiftUISocketSample · shameemreza/critterclan · dankinsoid/VDAnimation · halilozel1903/MoonWeight · designemail/Podcasts · demola234/rawg_ios · didisouzacosta/Formidable · Kushalbhavsar/FidgetText · garvit-exe/TicTacToe · p-x9/SwiftUIColor · BogdanZyk/Zingo · shameemreza/SaaSDashboard · heyrahulrs/ASETimerSwiftUI · lukereichold/arweave-swift · hcanfly/WeatherWithWidgets · avery-pierce/Cavy · itkhld1/FastingTimer · nssina/xkcd · alfianlosari/FirestoreInventoryTracker · Desbeers/Make-Books · renaudjenny/SoliArt · Septillion/Detect-Resolution-iOS · framna-dk/SwiftDataDecoupled · kaevinio/IONavigation · stolyarenkoks/Social-Feed-SwiftData-Demo · Glob0x17/xfinn · jaywcjlove/swiftui-texteditor · gh123man/ScrollViewLoader · fingerprintjs/fingerprint-device-intelligence-ios-demo · garretthanberg/Threads-Clone · ronan18/DriveLogger · noppefoxwolf/AttributedText · Charlyk/swift-theme-kit · roypadina/LanGuard

**They compile untouched: 26 of 49 (53 %)**, from 45 % of the batch before (after the most used libraries, `45fed4a` of Outrigger). Five of the 23 others cannot be iPhone apps
built from what is public: LanGuard, Make-Books and swiftui-texteditor's example are for the Mac, homem and Fingerprint's demo want closed libraries. Of the other 18:

| Apps | What stops them first |
| --- | --- |
| 9 | a library they use: JOSESwift, MarkdownUI (an older one), Splash, Nuke's and Gifu's older ones, TMSyntax, an older Composable Architecture, Lottie not found, Firebase's `@FirestoreQuery` |
| 8 | the app itself: `toolbar` ambiguous, `ProgressView`-like calls with other arguments, `CFMutableData` from `NSMutableData`, a socket's type, `Animation` called, `.placeholder` as a style |
| 1 | no source where its project says it is (Threads-Clone) |

**Scored beside iOS** (run [52649427181](https://github.com/Scorbutics/motu/actions/runs/52649427181), iOS 18.5; our screens frozen before anything they showed was mended). 23 were recorded; three did not
build on the runner (Formidable's packages, ImageCropper's and SSSwiftUISpinnerButton's own examples), so **20 are scored: 9 meet the bar untouched (45 %)**, fewer than the batch before (13 of 20).

| App | Within 4 points | Meets the bar | Why not |
| --- | --- | --- | --- |
| AI-Animation-Demo, wordle-clone, SwiftThemeKit, TicTacToe, FidgetText, SaaSDashboard, ASETimerSwiftUI | 100 % | yes | |
| iOSHelloAnimation | nothing but a drawing | yes, by eye | |
| MoonWeight | 95 % | yes | |
| pomodoro-timer-ios, FastingTracker, FastingTimer | 90 to 100 % of the first screen | no | stopped at the timer's start: a text that ticks was not drawn |
| SwiftDataDecoupled | 100 % | no | Add added nothing: SwiftData never saved by itself |
| critterclan | 100 % | no | light where its Info.plist asks for dark |
| SwiftUIColor | 100 % | no | two of the bar's symbols missing |
| Ebay-Redesign | 85 % | no | a picker's menu 12 points aside and 5 up; 1.09 s for one tap |
| xkcd | 80 % | no | the title's font, a symbol; its pictures had not come yet |
| WeatherWithWidgets | 28 % | no | no text: `UIFontMetrics.scaledValue` answered 0 |
| Detect-Resolution-iOS | 0 % | no | the phone's name was empty, which moves the rest by 10 points |
| Podcasts | its title only | no | the list is empty: iTunes' server refuses this cloud machine (403, `curl` too), most of the time |

What misses is nearly all something not there; what is there is where iOS puts it. The layout is no longer what stops an app.

**After mending what they showed (2026-12-30; not a score: these apps are no longer unseen). 36 of the 49 compile (73 %), all 36 link, open and stay open, and 17 of the 20 scored meet the bar.** 45 % and 53 %
stay the figures for unseen apps until another batch is measured.

- **Now meeting it**: the three timers (96 to 100 % on every screen), critterclan (dark), WeatherWithWidgets (40 of 40, from 11), Detect-Resolution-iOS, Podcasts (16 of 16 when the server answers), xkcd (27 of 27; its Home symbol is a
  stand-in of another shape).
- **Still not**: SwiftUIColor (all in place, but the symbol of an iPod is a product of Apple's, not drawn: its tab has none), Ebay-Redesign (the menu's place, waiting for a probe of several on iOS; 1.03 s for a tap).
- **Not to be judged from its recording**: SwiftDataDecoupled. After Add, iOS's list is still empty in the picture, ours has its row. The context saves by itself on both, on iOS after a while (the app's list waits for that save), here at once.
  The table above failed it for a row iOS did not show either.
- **What the re-run found that no test had**: an app opened whole did not read its Info.plist's dark (only an island did); a finger that rests before it moves scrolls from its tenth point (390 of 400, here and in Night).
- **What opening the ten new ones found**: a window whose content is one `if` without an `else` was drawn empty (SoliArt); a UIKit view an app wraps was asked its size without being told the room it has,
  and a text view answered nought (AttributedText). UnifiedBlurHash's picture is not in its repository. These ten have been opened, not compared with iOS nor used.
- **The 13 that do not compile**: five cannot (three Mac apps, two closed libraries), one has no source where its project says; the others are one app each (TMSyntax's C header, `@FirestoreQuery`, an older MarkdownUI's
  text attachments, VDAnimation, an ambiguous `toolbar`), and two whose own code does not fit its libraries (rawg_ios, IONavigation's example).

### The fifth unseen batch (2026-12-30)

Names 241 to 480 of the same list of open-source apps: 240 projects, 75 of them apps, 50 ordinary ones.

**They compile untouched: 28 of 50 (56 %)**, from 53 %. Three of the 22 others cannot be built by anyone (files missing from the repository or moved from where the project says, a Mac-only type), three need a
library that is closed. 27 link, 26 open (ChargeTrip-GraphQL stopped at launch; Billsly needs a calendar written in Objective-C).

**Scored beside iOS** (run [52689017566](https://github.com/Scorbutics/motu/actions/runs/52689017566), iOS 18.5; our screens frozen before anything was mended). Of the 26, three were left out before scoring (a lone
"Hello, world!", a copy of Expenso, one of live GitHub data refused here). Two of the 23 did not build on the runner (FSView, OneTapSwiftUI), and Friendface asks for its rows in no order, so its screens cannot be paired.
**20 are scored: 12 meet the bar untouched (60 %)**, from 45 %; 70 % is the finish line.

| App | Within 4 points | Meets the bar | Why not |
| --- | --- | --- | --- |
| BlackJack, ChildContextsForEditing, Foody, Pedometer, Podcast, SwiftUI-Task-Planner, Tagly, YouTube (a chat), an-app-from-scratch, xrello | 100 % | yes | |
| iNews | 94 % | yes | |
| SnakeGame | 86 %, its potion at random; the rest 100 % | yes | |
| PageView.SwiftUI | 100 % | no | 1.1 to 1.2 s for a tap |
| ExpandableText | 100 % | no | italics drawn upright; Latin lines at the left in a right-to-left layout |
| swipe-select-swiftui | 100 % | no | a segmented control in the bar, 10 points wide instead of 85 |
| wordle-swiftUI | 100 % | no | the message "That is not a word" is not drawn |
| ToDo | 87 % | no | rows 78.5 points tall instead of 79 |
| iTunesClone | 86 % | no | no button to clear the search; one step went to another control of the same name on each side |
| Movies | 83 % | no | an indicator beside each poster, which moves them 10 points apart |
| SlidingPuzzle | its numbers at random | no | the empty tile as low as its empty text |

Twenty apps are few: 60 % of 20 could be 40 % or 80 % of all of them.

**After mending what they showed (not a score).** PageView takes 0.43 s for a tap, from 1.1; ToDo, ExpandableText, swipe-select-swiftui and Movies' rows are where iOS has them. wordle-swiftUI's missing message stands.

### The sixth unseen batch (2026-12-30)

The next 240 names of the list, 58 ordinary apps.

**They compile untouched: 31 of 58 (53 %)**, from 56 %: no better. About twelve of the 27 others cannot be built as iPhone apps from what is public. 29 link, 25 open.

**Scored beside iOS** (run [52720735771](https://github.com/Scorbutics/motu/actions/runs/52720735771), iOS 18.5; our screens frozen before anything was mended). Twenty were sent; 16 were recorded, and
NetflixClone stopped here at its Search, which fails whatever iOS shows. **17 are scored: 9 meet the bar untouched (53 %)**, from 60 %; 70 % is the finish line.

| App | Within 4 points | Meets the bar | Why not |
| --- | --- | --- | --- |
| DarnWordle, HabitTracking, HangMan, MyMoodz, DraggableGridView, EffortRatingView, SwiftMotionKit, swCalculatorClone, walletui | 99 to 100 % | yes | |
| CruiseControl | 97 % | no | the symbols of a steering wheel and a gauge missing, a pencil drawn black |
| amazing-recipes | 94 % | no | the bottom bar's buttons in the middle, at the leading edge on iOS |
| TwitterClone | 75 % | no | room left for a bar whose title is empty |
| memento | 26 % | no | page dots 36 points too high, symbols of other heights, a badge missing |
| Connect-4 | 18 % | no | a Chinese colon too wide by 1.3 points wraps a line, which moves the rest |
| mint-leaf | 0 % | no | it has no launch screen: iOS runs it 320 by 480 points, enlarged, with black above and below |
| swiftui-core-data-with-model | 100 % | no | its count stays 0: a cast between controllers of two result types failed |
| NetflixClone | not recorded | no | stopped at Search: a request over HTTP/2 redirected |

Three were not scored for want of a recording: CentSage (no simulator its project accepts), Lumi (its own code does not build under that Xcode), myreads (a CocoaPods library).

**Taken together, the fifth and the sixth: 59 of 108 compile (55 %) and 21 of 37 meet the bar (57 %).** One batch says little by itself: these two are within chance of each other. No rise from one to the other can be claimed.

**After mending (not a score): 38 of the 58 compile.**

### The seventh unseen batch (2026-12-30)

The rest of the list of names, 31 ordinary apps.

**They compile untouched: 17 of 31 (55 %)**; 24 after mending. The seven others cannot be built from what is public: a file of keys kept back (GymGrind), Google's closed libraries (SuHDoku,
SNMapServices), Dolby's (daaplay), a Rust binary (Monday), iOS 26 (BeatTime), a type of a library that is gone (PackageDelivery).

**Scored beside iOS** (runs [52742219291](https://github.com/Scorbutics/motu/actions/runs/52742219291) and [52749864338](https://github.com/Scorbutics/motu/actions/runs/52749864338); our screens frozen
before anything was mended). **13 are scored: 8 meet the bar untouched (62 %).** A fourteenth, swiftui-stretchy-header-ui, does not build under that Xcode.

| App | Within 4 points | Meets the bar | Why not |
| --- | --- | --- | --- |
| AxisRatingBar, CaffeinePal, ModernSlider, RetroAchievementsUI, goalsapp-swiftui, stylishintro | 100 % | yes | |
| SwiftUI-Playing-Cards | its cards at random; the rest 100 % | yes | |
| TicTacToe | 93 % | yes | |
| Snappable | 96 % | no | its carousels do not move under a finger |
| redactable-ios | 83 % | no | placeholders: pictures not blanked, bars too faint |
| Memorize | its deck at random | no | a button of the bar is missing: its symbol has no drawing |
| InshortsCloneApp | 0 % | no | a bar 5⅓ points too high moves the page |
| SwiftUI-UrlaunchedMerryChristmasCard | the same layout | no | no falling snow (CAEmitterLayer), another font for Chalkduster |

**After mending (not a score):** Snappable and InshortsCloneApp are at 100 %, redactable-ios looks as iOS does. Snappable's fault was a large one: **no sideways scroll view inside a page or a list that scrolls
could be moved at all**. The recordings before had looked at such pages without moving a carousel.

**The fifth, sixth and seventh together: 76 of 139 compile (55 %), 29 of 50 meet the bar (58 %).** The finish line is 80 % and 70 %. The three batches do not rise: 56, 53, 55 % and 60, 53, 62 %. About a
third of the apps that do not compile cannot be built by anyone from public sources; of the others alone, about 66 % compile.

**Symbols.** 637 surveyed apps name 1,853 symbols; 144 had no drawing here. iOS knows 76 of them (metrics run [52768330136](https://github.com/Scorbutics/motu/actions/runs/52768330136), one Mac of
two: the other was cancelled). 53 now have a stand-in in the box iOS gives them, Memorize's among them; the other 23 are mostly Apple's own marks and stay undrawn. The other 68 names do not exist on iOS either.

### What the compile score leaves out (2026-12-30)

Agreed with the project's owner: an app nobody can build from public sources is not counted. The finish line stays 80 % and 70 %. **Written before the eighth batch was looked for.** Whether an app is
left out is read from its sources **before it is compiled here**, so that an app which compiles is left out as one that does not:

- **Not buildable by anyone**: its project names a source file its repository does not hold; it wants a library published only as a binary (Google's ads, maps and cast, Mapbox's core, Dolby's, a framework or
  archive kept in the repository without its source); a repository it depends on is gone. A key or type of its own that turns out to be left out (`Secrets.apiKey`) is found only by compiling: such an app
  compiles nowhere, and is left out then, by name.
- **Outside the target, counted apart**: what needs iOS 26's SDK. Anyone with Xcode 26 builds it; our oracle is iOS 18.5. This is a choice of ours, not a fault of the app's, and is always told beside the score
  (48 of the 528 ordinary apps surveyed, 9 %).
  **They are the next goal once the finish line is reached** (decided by the project's owner, 2026-12-30: a growing share of the apps). It needs an oracle of iOS 26 beside the one of 18.5, which stays;
  the bars, buttons and tabs measured again and drawn a second way; and the names iOS 26 added. Until then these apps are listed by name in each batch, to begin from.

Both figures are given for each batch, the new one and the old one over all ordinary apps, so that batches can be compared.

### The eighth unseen batch (2026-12-30)

**Written before any of them was compiled, on iOS or on Linux.** The names were used up, so a new search was made (GitHub, Swift, not archived, 1 to 400 stars, by other topics beside `swiftui` and other words of
the description): 3,631 found, 1,229 with a licence, no fork, under 150 MB and in no list or search before. The first 240 in the order of the SHA-256 of their names; the same sift: 105 are iPhone apps
drawn by SwiftUI with a project (36 have no iOS app target, 40 no project, 22 only XcodeGen's, 4 no SwiftUI, 1 is not drawn by it, 20 are for iOS 26 only, 12 over 30,000 lines); by the same boundary 72 are ordinary.

**Left out before compiling**, by the rule above: none that nobody can build; four that need iOS 26's SDK (tgpatrick/PeePal, Harshshah6/Melotune-IOS, breathe-OSS/breathe-ios, MeTerminator/MeT-Music_iOS). **68 count**:

angelosstaboulis/SwiftUIQRCodeGenerator · t1chita/Fetch---iOS-Coding-Challange · dipiro/HackerNewsHeadlines · Shakshi3104/BatteryXD · otaviokz/SwiftUICharts · kokoro-aya/asagiri · jdspoone/SwiftUITextFieldValidation · ajaygandecha/pocketchem · unknown1924/DALL-E-ios · newalert/QR-Gen · bengidev/openzone-swifters · angelosstampoulisgithub/SwiftUIMovieFlixNavigationPath · Brsrld/BombNews · ProsperLiao/EmojiArt · angelosstampoulisgithub/SwiftUIMovieFlixUpdated · fyreplace/fyreplace-apple · csbarlas/combi · raulpenya/iOS-DroneApp-Clean-Architecture-MVVM · wanharaderta/Game-Catalogue-v2 · rosst22/studylapse · callstack-internal/rock-brownfield-example · SlayterDev/iOSPlateSolver · magmatti/city-explorer · adrenalinehit/CatCodes · tewha/ItemEditor · cute-catgirl/Loft · Kantagonist/OpenFitnessTracker · Fluent-Health/featbit-ios-sdk · joelzarco/iCalorie-tracker · wmorgue/OnflowStatus · teenagelove/TravelSchedule · Bugrayenidunya/SwiftCharts · Azonaz/GreekWordsA2 · M-Nabeegh/flight-log · mekedron/WeatherWallpapers · angelosstaboulis/ScrollNumber · markhorix/SwiftUI-WeatherApp · vdhamer/SwiftLee-Aggregator · AudioKit/Keyboard · Vatsalya2003/wavlo · lycstar/MusicApp · adpaladines/Recipes · teenagelove/TodoListApp · mshibanami/Popopover · javanli/SwiftUI-Navigator · renaudjenny/WeeklyRecipePlanning · yidev0/ActivityView · wissehes/zermelo-app-ios · asgharas/DecomposeKMPDemo · aaryankotharii/Corona-Widget · gh123man/SwiftUI-RenderLock · rohitpaul1998/Buck-Wise · bekir1184/ApexDash · cassardp/capelo · anish0123/playNLearn · liamlai88/hermes-agent-clients · nealight/gather · muhammedelsami/SwiftUI_GithubDevelopersApp · Shahmaz0/Musicy · angelosstampoulisgithub/WeatherAssignment · markbattistella/PowerKit · muhittincamdali/SwiftExtensions · atereshkov/stock-portfolio-tracker · Julian1612/TeymiaHabit · henriqueotogami/Stanford-CS193p-Apps · PacktPublishing/SwiftUI-Covid19-Statistics-Tracking-with-REST-API-and-Swift-5 · angelosstampoulisgithub/RadarAnimation · angelosstampoulisgithub/SwiftUIViper

**They compile untouched: 43 of 66 (65 %)**; by the old count, over all 72 ordinary apps, 43 (60 %). Two more are left out, found by compiling, for a type their own repository does not hold:
cassardp/capelo (`Secrets`) and henriqueotogami/Stanford-CS193p-Apps (one of its sources still has Xcode's `<#code#>` in it). **All 43 link and open**, the first batch of which every one does.
These names have fewer stars than those before (from 1), and may be simpler: the figure is not quite of the same kind.

The survey said 44: rohitpaul1998/Buck-Wise did not build, for an error inside a macro's expansion, which the survey did not count. It does now.

**What stopped the others, mended in Outrigger.** None is keyed on an app:

- a project that says `Models` where the disk has `models`, as a Mac allows (playNLearn);
- a comment after `@Relationship(...)` on its line, which hid what `@Model` writes of the property (Buck-Wise);
- `@Query let`, which a macro allows and a property wrapper does not (asagiri);
- Core Data's generated classes in a project where everything is the main actor's (TodoListApp);
- `Transaction()`, StoreKit's as well as SwiftUI's, for the stand-in had an empty initializer iOS's has not (ApexDash);
- the Composable Architecture with `@Bindable`, and an empty module that only says a package's version (openzone-swifters, which got further and still does not build);
- a notification's closure that calls its own class, before Swift 6 (wavlo); a colour literal where Core Graphics' colour is asked for (Keyboard);
- names that were missing: Core Data's fetch indexes, a PDF's title and author, encodings by their Internet names, `ShortcutsLink`, a link's archive, Firestore's cursors, Google Sign-In 6's calls, and a stand-in for TOCropViewController.

**With these, 59 of the 66 build** (not a score); 58 open. ApexDash gives no first screen in 40 seconds: it animates six full dashboards at once, too much for software drawing.

Seven stay: openzone-swifters (a macro of the Composable Architecture crashes the compiler here), a Kotlin library (DecomposeKMPDemo), React Native (rock-brownfield-example), gRPC over C libraries (fyreplace-apple), code made by OpenAPI's build plugin (TravelSchedule), video decoding
(studylapse), and Musicy, which gives an `Expression<UInt64>` to an `Expression<Int64>`: probably it compiles nowhere at this commit, but we count it as a failure.

**Beside iOS** (run [52839443848](https://github.com/Scorbutics/motu/actions/runs/52839443848), which ended at its limit of four hours after 20 of 24 apps, and the last three in run [52881239734](https://github.com/Scorbutics/motu/actions/runs/52881239734)). Scored with nothing mended since the pictures were drawn here:

| App | Items within 4 points | Meets the bar | What misses |
|---|---|---|---|
| ActivityView | 100 % | yes |  |
| ItemEditor | 100 % | yes |  |
| OpenFitnessTracker | 100 % | yes |  |
| ScrollNumber | 100 % | yes |  |
| SwiftUI-Navigator | 100 % | yes |  |
| SwiftUICharts | 100 % | yes |  |
| SwiftUIMovieFlix | 100 % | yes |  |
| SwiftUIQRCodeGenerator | 100 % | yes |  |
| iCalorie-tracker | 100 % | yes |  |
| iOS-DroneApp | 100 % | yes |  |
| SwiftUI-RenderLock | 100 % | yes | |
| SwiftUI_GithubDevelopersApp | 100 % | yes | |
| hermes-agent-clients | 100 % | no | its editor is grey, not white in a frame |
| combi | 96 % | no | the backgrounds of its fields are not drawn (`.background.quaternary`) |
| OnflowStatus | 100 % | no | the button that sorts, in the bar, has no colour (`darkTextColor` of a colour set) |
| SwiftCharts | 100 % | no | a bar chart by months: bars, colours and legend are wrong |
| Fetch | 95 % | no | Windows line ends drawn as boxes |
| WeeklyRecipePlanning | 83 % | no | a number's field is narrower; a tab bar without its background |
| GreekWordsA2 | 76 % | no | in Russian here |
| pocketchem | 72 % | no | a tab bar without its background; a header's icon |
| CatCodes | 47 % | no | a stack in a pushed page: two bars over each other; the search field |
| flight-log | 15 % | no | our pictures were taken during its splash of 1.35 s, one behind iOS's: our tool's fault; a search field that does not scroll away |

**12 of the 22 meet the bar (55 %).** With the batches before: 41 of 72 (57 %). Not among them: Popopover, one of whose packages needs Xcode 26 (outside the target), and zermelo-app-ios, whose project
names a settings file it does not hold (nobody can build it: left out).

**After mending (not a score):** Fetch, OnflowStatus, SwiftCharts, pocketchem and hermes-agent-clients look as iOS does, every matched item within 4 points. Still apart: flight-log (at 100 % by its places, but a
section's header that iOS keeps at the top while its rows go by is scrolled away here), CatCodes (a back button's title too long by its neighbour), GreekWordsA2 (rows of 48 for iOS's 44 with insets of its own,
a coloured back arrow), WeeklyRecipePlanning (a number's field narrower than iOS's) and combi (the keyboard stays under an alert). The shared faults behind the ten: a search field that comes and goes with what
is scrolled, a stack inside a pushed page, the background of a tab bar, a list's least row height, an editor's background, a header's icon, levels of the background, and charts beside dates and coloured by numbers.

**Next to do, found by eye:** headers that stay (`pinnedViews`, and a plain list's sections). 20 and 58 of the 740 apps cloned so far use them, by their sources. How iOS draws one over the rows has to be recorded first.

### Five hundred names to mend from (2026-12-31)

**Written before any of them was fetched.** Names 241 to 740 of the eighth batch's search are used up on purpose: surveyed all at once, and what stops the most of them is mended first. They score nothing but
their own first compile, before any mending. **Names 741 to 1,229 are kept unread for the batches that are scored after it.**

**161 of them count as ordinary iPhone apps by the same sift and boundary. Compiled untouched: 104 (65 %)**, the figure of the eighth batch over again: from two and a half times as many apps, it is a steadier one.

**After mending: 124 of 161 (77 %)** in one survey of them all, and 60 of the 68 of the eighth batch; no app that compiled before stopped. chatgpt-client followed after it (swift-nio-ssl, swift-atomics).

What was mended, by how many it stopped. None is keyed on an app:

- packages of Swift 6 were never seen to be so (their version stands in a comment, which was taken out first): regular expressions written `/…/` and what Swift 6 always has on;
- names Apple's frameworks have and the stand-ins had not: Bonjour's services, Core Data's attribute types, item providers' visibility, trust evaluated on a queue, Network's DNS errors, a chart's description to a screen reader, required initializers;
- Objective-C's ways of a Mac: key-value coding of any object, fonts and numbers bridged by `as`, blocks with objects in them, overrides of what an extension computes;
- a bridging header's C libraries, seen by every file; names of pictures of one letter; the word "class" in a comment, which hid the class after it;
- OneSignal, by a stand-in.

**Left out by the rule, found by compiling:** nobody can build Pinplore, HabitPilot, swift-favqs, HAConnect, TaskTrigger, Anagrams, FireUI, Music-Player, TonesChat, place-ios, ConvictConditioning, UM-SalaryPub and tic-tac-toe at their commits
(files, types or keys not in the repository, or names their libraries no longer have); KlierSky, stem-examples and HomePad want a library that is only a binary; ai-monitor and othello-claude-4 are for the Mac;
SwiftUI-Days, bowtie2 and ez-recipes-ios need iOS 26. That reading was made after the compile and by hand, so it is no score: of the 140 others, 125 build now (89 %), and 104 did untouched (74 %).

**What stays** is one app each: gRPC, LeanCloud, Facebook's and other Objective-C libraries, lists of an Objective-C class's methods, a package of the app's own repository pinned to an older commit of itself (WeaveDI), an older Composable Architecture.
There is no large shared cause left in these 161. The honest score is the next batch's, from the names kept unread.
