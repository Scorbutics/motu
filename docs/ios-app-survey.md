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
| UIKit members | 15 | Common ones: `UISceneSession.role` (8), `UIWindow.rootViewController` (6), `UIApplication.open` and `.windows` (6), `UIScreen.bounds` (5). `oracle/stubs/generate.mjs` keeps the members the apps are counted to use, and the count misses many whose receiver's type is inferred. |
| Third-party packages | 15 | 40 or so modules, none in more than 3 apps (Firebase 3; Alamofire, Kingfisher, SwiftSoup 2). |
| Foundation on Linux | at least 7 | `LocalizedStringResource` (7), `NSUserActivity` (6), `NSItemProvider` (5). |
| SwiftUI itself | 7 for the first | `UIApplicationDelegateAdaptor` (7), `fileImporter` (4), `@Previewable` and `onContinueUserActivity` (3), `ColorPicker` (2); then some 40 names in one app each. |
| Apple frameworks with no stub | 7 for the first | WidgetKit 7, Charts 5, WebKit 4; LinkPresentation, MapKit, CoreSpotlight, AuthenticationServices, CryptoKit 3. |
| Objective-C runtime | 6 | `#selector`, mostly for notifications and gesture targets. |

The survey also gives every app two imports our Linux hosts do not: FoundationNetworking (`URLSession`)
and motu's CoreData (`@FetchRequest` in a file importing SwiftUI alone). The hosts need them too.

## How far to trust it

- Compiling is not working: nothing here was launched or looked at.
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
