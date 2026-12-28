# iOS on WebAssembly: dependency triage

Plan step 8 of the WebAssembly port (the fork's `linux/wasm`, [Docs/Wasm.md](https://github.com/Scorbutics/OpenSwiftUI/blob/linux/wasm/Docs/Wasm.md)):
before porting anything, what the corpus apps link, and what kind of code each dependency is. The
corpus is the 30 apps of `oracle/coverage/apps.txt`, each at the commit `weights.json` records.
Nothing is ported here.

## Method

`oracle/coverage/dependency-triage.py <apps-dir> <deps-dir>` writes `oracle/coverage/dependencies.json`.

- **What an app links**: every committed `Package.resolved` (direct and transitive SwiftPM
  packages), the Xcode project's package references, `Package.swift` manifests, the committed
  `Pods/` directory and `Podfile`, Cartfiles, vendored `.framework`/`.xcframework` bundles and git
  submodules. A project that links Firebase's `FirebaseAnalytics` product also links the closed
  `GoogleAppMeasurement`, which a project with no `Package.resolved` does not list.
- **What a dependency is**: its own files at the version the app pins (a blobless clone, file
  names and `Package.swift` only; pods from the app's `Pods/`), tests, examples, docs and
  benchmarks left out. A binary target or bundle with no source is a binary. Otherwise the hardest
  language it holds: Objective-C over C/C++ over Swift, since one Objective-C file needs an
  Objective-C runtime, which neither Linux's Swift nor WebAssembly has. Binaries, and the packages
  whose file counts mislead, are read by hand (`OVERRIDES` in the script, each with its reason).
- **Classes**: Swift source · C or C++ source · Objective-C source · closed binary SDK with a public
  interface (a vendor's service, shipped only as a binary) · closed pure-computation binary (a
  library consumed as a prebuilt binary; all five here are prebuilts of code that is open upstream,
  so they can be rebuilt from source) · build or test time only (SwiftLint plugins, swift-syntax for
  macros, test libraries: never in the app).
- **An app is blocked by** the hardest class among its runtime dependencies.

Nine packages are read at their default branch, not a pinned version: those pinned to a branch,
or whose version tag is named otherwise (alamofire, swifttreesitter, both date-acnhevents,
swiftuikit, iqkeyboardmanager, portainerkit, hotkey, swiftuirefresh). Twitimer-iOS commits no
`Package.resolved`: its transitive packages are not listed (Firebase's would be).

## Summary

145 distinct dependencies in 30 apps.

| Class | Dependencies | Apps linking one | Apps for which it is the hardest class |
| --- | --- | --- | --- |
| Swift source | 91 | 22 | 8: later, GoCycling, MovieSwiftUI, github-contributions-ios, Pokemon-SwiftUI, Harbour, Expenso-iOS, NYTimes-iOS |
| C or C++ source | 13 | 4 | 1: IceCubesApp |
| Objective-C source | 23 | 11 | 7: ACHNBrowserUI, cronica, foqos, dimeApp, macai, Gifski, pika |
| closed binary SDK with a public interface | 6 | 4 | 4: Jotify, Basic-Car-Maintenance, Twitimer-iOS, edhita |
| closed pure-computation binary | 5 | 3 | 2: OpenFind, CodeEdit |
| build or test time only | 6 | 5 | — |
| no code | 1 | 1 | — |
| (no dependency at all) | — | — | 8: CoronaVirusTrackerSwiftUI, Weather, hush, OpenScanner, MiniWatts, Skailer, Wiggles-iOS, PostDemo |

- **8 apps link nothing** and **8 more link Swift source only**: 16 of 30 need no dependency
  ported beyond compiling Swift packages for wasm32 (and whatever Apple frameworks they call, which
  this triage does not count).
- **C and C++** (13): swift-markdown's cmark, tree-sitter, leveldb, nanopb, Firestore's
  gRPC/BoringSSL/abseil stack, and one-file C shims in swift-markdown, swift-glob and LogStream.
  Portable C should build with the WASI SDK's clang as HarfBuzz and FreeType did for the fork; none
  of these has been tried yet, and gRPC/BoringSSL need sockets and threads WASI lacks.
- **Objective-C** (23) blocks 7 more apps. For most it is one library: Sentry (cronica, dimeApp,
  Gifski), Sparkle (foqos, macai, pika: a macOS updater, absent from an iOS build), SDWebImage and
  RevenueCat 3 (ACHNBrowserUI). Two Swift packages hold a single Objective-C file each
  (CodeEditTextView, TextStory).
- **Closed binary SDKs** (6) block 4 apps, all for Google: Firebase Analytics (GoogleAppMeasurement)
  in Basic-Car-Maintenance, Twitimer-iOS and Jotify, and Google Mobile Ads with its consent SDK in
  edhita. No source exists to port: these need a stand-in.
- **Pure-computation binaries** (5) block 2: OpenFind vendors Realm, CodeEdit links its prebuilt
  tree-sitter grammars. Both are open upstream.

## Per app

| App | Dependencies | Hardest class | What sets it |
| --- | --- | --- | --- |
| aheze/OpenFind | 11 | closed pure-computation binary | vendored:realm.xcframework, vendored:realmswift.xcframework |
| alfianlosari/CoronaVirusTrackerSwiftUI | 0 | none |  |
| alyssaxuu/later | 2 | Swift source | sindresorhus/launchatlogin, soffes/hotkey |
| AnthonyH93/GoCycling | 1 | Swift source | telemetrydeck/swiftsdk |
| bpisano/Weather | 0 | none |  |
| CodeEditApp/CodeEdit | 34 | closed pure-computation binary | codeeditapp/codeeditlanguages |
| Dimillian/ACHNBrowserUI | 7 | Objective-C source | revenuecat/purchases-ios, sdwebimage/sdwebimage |
| Dimillian/IceCubesApp | 18 | C or C++ source | swiftlang/swift-cmark, swiftlang/swift-markdown |
| Dimillian/MovieSwiftUI | 1 | Swift source | dimillian/swiftuiflux |
| eggerco/cronica | 4 | Objective-C source | getsentry/sentry-cocoa |
| foqos-community/foqos | 2 | Objective-C source | sparkle-project/sparkle |
| latelunchapps/github-contributions-ios | 2 | Swift source | onevcat/kingfisher, scinfu/swiftsoup |
| leathalman/Jotify | 27 | closed binary SDK with a public interface | pod:FirebaseAnalytics, pod:GoogleAppMeasurement |
| mikaelacaron/Basic-Car-Maintenance | 15 | closed binary SDK with a public interface | google/googleappmeasurement, googleads/google-ads-on-device-conversion-ios-sdk |
| mouredev/Pokemon-SwiftUI | 1 | Swift source | alamofire/alamofire |
| mouredev/Twitimer-iOS | 6 (no Package.resolved: transitive dependencies not listed) | closed binary SDK with a public interface | google/googleappmeasurement |
| oblador/hush | 0 | none |  |
| pencilresearch/OpenScanner | 0 | none |  |
| rafsoh/dimeApp | 8 | Objective-C source | getsentry/sentry-cocoa |
| Renset/macai | 5 | Objective-C source | sparkle-project/sparkle |
| ResistanceTo/MiniWatts | 0 | none |  |
| rrroyal/Harbour | 6 | Swift source | rrroyal/commonskit, rrroyal/indicatorskit, rrroyal/keychainkit, rrroyal/networkkit, rrroyal/portainerkit |
| sameersyd/Expenso-iOS | 2 | Swift source | pod:Charts, pod:lottie-ios |
| sameersyd/Skailer | 0 | none |  |
| sameersyd/Wiggles-iOS | 0 | none |  |
| sindresorhus/Gifski | 5 | Objective-C source | getsentry/sentry-cocoa |
| superhighfives/pika | 4 | Objective-C source | sparkle-project/sparkle |
| TheCodeMonks/NYTimes-iOS | 3 | Swift source | ashleymills/reachability.swift, onevcat/kingfisher, scinfu/swiftsoup |
| tnantoka/edhita | 4 | closed binary SDK with a public interface | googleads/swift-package-manager-google-mobile-ads, googleads/swift-package-manager-google-user-messaging-platform |
| xiaoyouxinqing/PostDemo | 0 | none |  |

## Dependencies by class

### Closed binary SDK with a public interface

| Dependency | Files (Swift / ObjC / C, C++) | Apps | Note |
| --- | --- | --- | --- |
| google/googleappmeasurement | 0 / 3 / 0, 2 binary target(s) | Basic-Car-Maintenance, Twitimer-iOS | Google Analytics for Firebase: binary only |
| googleads/google-ads-on-device-conversion-ios-sdk | 0 / 1 / 0, 1 binary target(s) | Basic-Car-Maintenance | binary only |
| googleads/swift-package-manager-google-mobile-ads | 1 / 0 / 0, 1 binary target(s) | edhita | Google Mobile Ads: binary only |
| googleads/swift-package-manager-google-user-messaging-platform | 0 / 1 / 0, 1 binary target(s) | edhita | UMP consent: binary only |
| pod:FirebaseAnalytics | 0 / 0 / 0, binary bundle | Jotify | binary only (vendored frameworks in Pods/) |
| pod:GoogleAppMeasurement | 0 / 0 / 0, binary bundle | Jotify | binary only (vendored frameworks in Pods/) |

### Closed pure-computation binary

| Dependency | Files (Swift / ObjC / C, C++) | Apps | Note |
| --- | --- | --- | --- |
| codeeditapp/codeeditlanguages | 5 / 0 / 0, 1 binary target(s) | CodeEdit | CodeLanguagesContainer: prebuilt tree-sitter grammars, open C upstream |
| google/abseil-cpp-binary | 0 / 1 / 0, 1 binary target(s) | Basic-Car-Maintenance | prebuilt of open abseil-cpp |
| google/grpc-binary | 0 / 3 / 0, 3 binary target(s) | Basic-Car-Maintenance | prebuilt of open gRPC and its BoringSSL |
| vendored:realm.xcframework | 0 / 0 / 0, binary bundle | OpenFind | Realm database core, prebuilt of open C++/Objective-C (realm-swift) |
| vendored:realmswift.xcframework | 0 / 0 / 0, binary bundle | OpenFind | RealmSwift, prebuilt of open Swift |

### Objective-C source

| Dependency | Files (Swift / ObjC / C, C++) | Apps | Note |
| --- | --- | --- | --- |
| chimehq/textstory | 13 / 1 / 0 | CodeEdit |  |
| codeeditapp/codeedittextview | 92 / 1 / 0 | CodeEdit |  |
| firebase/firebase-ios-sdk | 407 / 450 / 243, 3 binary target(s) | Basic-Car-Maintenance, Twitimer-iOS | Objective-C, C++ and Swift; its closed part, FirebaseAnalytics, is GoogleAppMeasurement (listed on its own); FirebaseFirestoreInternal is a prebuilt of open C++ |
| getsentry/sentry-cocoa | 777 / 182 / 58, 7 binary target(s) | cronica, dimeApp, Gifski | SwiftPM takes prebuilt xcframeworks of its own open Objective-C/C source |
| google/app-check | 0 / 34 / 0 | Basic-Car-Maintenance |  |
| google/googledatatransport | 24 / 31 / 5 | Basic-Car-Maintenance |  |
| google/googleutilities | 1 / 23 / 0 | Basic-Car-Maintenance |  |
| google/gtm-session-fetcher | 0 / 12 / 0 | Basic-Car-Maintenance |  |
| google/interop-ios-for-google-sdks | 0 / 1 / 0 | Basic-Car-Maintenance |  |
| google/promises | 22 / 20 / 0 | Basic-Car-Maintenance |  |
| pod:FirebaseAuth | 0 / 110 / 0 | Jotify |  |
| pod:FirebaseCore | 0 / 16 / 0 | Jotify |  |
| pod:FirebaseCoreDiagnostics | 0 / 1 / 1 | Jotify |  |
| pod:FirebaseDynamicLinks | 0 / 14 / 0 | Jotify |  |
| pod:FirebaseFirestore | 0 / 30 / 169 | Jotify |  |
| pod:FirebaseInstallations | 0 / 18 / 0 | Jotify |  |
| pod:GoogleDataTransport | 0 / 18 / 1 | Jotify |  |
| pod:GoogleUtilities | 0 / 16 / 0 | Jotify |  |
| pod:GTMSessionFetcher | 0 / 4 / 0 | Jotify |  |
| pod:PromisesObjC | 0 / 19 / 0 | Jotify |  |
| revenuecat/purchases-ios | 0 / 30 / 0 | ACHNBrowserUI |  |
| sdwebimage/sdwebimage | 0 / 68 / 0 | ACHNBrowserUI |  |
| sparkle-project/sparkle | 12 / 108 / 14, 1 binary target(s) | foqos, CodeEdit, macai, pika | prebuilt of its own open Objective-C source; a macOS updater |

### C or C++ source

| Dependency | Files (Swift / ObjC / C, C++) | Apps | Note |
| --- | --- | --- | --- |
| davbeck/swift-glob | 8 / 0 / 1 | CodeEdit |  |
| firebase/leveldb | 0 / 0 / 73 | Basic-Car-Maintenance |  |
| firebase/nanopb | 0 / 0 / 3 | Basic-Car-Maintenance | its .m files are SwiftPM tests |
| pod:abseil | 0 / 0 / 54 | Jotify |  |
| pod:BoringSSL-GRPC | 0 / 0 / 333 | Jotify |  |
| pod:gRPC-C++ | 0 / 0 / 46 | Jotify |  |
| pod:gRPC-Core | 0 / 0 / 445 | Jotify |  |
| pod:leveldb-library | 0 / 0 / 39 | Jotify |  |
| pod:nanopb | 0 / 0 / 3 | Jotify |  |
| swiftlang/swift-cmark | 0 / 0 / 39 | IceCubesApp |  |
| swiftlang/swift-markdown | 91 / 0 / 1 | IceCubesApp |  |
| tree-sitter/tree-sitter | 1 / 0 / 17 | CodeEdit |  |
| wouter01/logstream | 4 / 0 / 1 | CodeEdit |  |

### Build or test time only

| Dependency | Files (Swift / ObjC / C, C++) | Apps | Note |
| --- | --- | --- | --- |
| apple/swift-syntax | 300 / 0 / 1 | CodeEdit | compiler-side: macros, run on the build machine |
| lukepistrol/swiftlintplugin | 2 / 0 / 0, 1 binary target(s) | Harbour, CodeEdit | SwiftLint build-tool plugin (binary tool) |
| pointfreeco/swift-snapshot-testing | 33 / 0 / 0 | CodeEdit | test library |
| simplydanny/swiftlintplugins | 5 / 0 / 0, 1 binary target(s) | Basic-Car-Maintenance | SwiftLint build-tool plugin (binary tool) |
| swiftlang/swift-syntax | 419 / 0 / 4 | Gifski | compiler-side: macros, run on the build machine |
| yusukehosonuma/swiftparamtest | 10 / 0 / 0 | OpenFind | test library |

### No code

| Dependency | Files (Swift / ObjC / C, C++) | Apps | Note |
| --- | --- | --- | --- |
| pod:Firebase | 0 / 0 / 0 | Jotify | umbrella pod, no code of its own |

### Swift source

| Dependency | Files (Swift / ObjC / C, C++) | Apps | Note |
| --- | --- | --- | --- |
| aheze/popovers | 29 / 0 / 0 | OpenFind, dimeApp |  |
| aheze/supportdocs | 18 / 0 / 0 | OpenFind |  |
| alamofire/alamofire | 48 / 0 / 0 | Twitimer-iOS, Pokemon-SwiftUI, dimeApp |  |
| apple/swift-async-algorithms | 63 / 0 / 0 | CodeEdit |  |
| apple/swift-collections | 322 / 0 / 0 | CodeEdit |  |
| apple/swift-protobuf | 250 / 0 / 0 | Basic-Car-Maintenance | its .cc files are a performance harness |
| ashleymills/reachability.swift | 7 / 0 / 0 | NYTimes-iOS |  |
| chimehq/concurrencyplus | 9 / 0 / 0 | CodeEdit |  |
| chimehq/jsonrpc | 11 / 0 / 0 | CodeEdit |  |
| chimehq/languageclient | 9 / 0 / 0 | CodeEdit |  |
| chimehq/languageserverprotocol | 63 / 0 / 0 | CodeEdit |  |
| chimehq/processenv | 3 / 0 / 0 | CodeEdit |  |
| chimehq/rearrange | 9 / 0 / 0 | CodeEdit |  |
| chimehq/swifttreesitter | 58 / 0 / 0 | CodeEdit |  |
| chimehq/textformation | 20 / 0 / 0 | CodeEdit |  |
| codeeditapp/aboutwindow | 22 / 0 / 0 | CodeEdit |  |
| codeeditapp/codeeditkit | 26 / 0 / 0 | CodeEdit |  |
| codeeditapp/codeeditsourceeditor | 157 / 0 / 0 | CodeEdit |  |
| codeeditapp/codeeditsymbols | 1 / 0 / 0 | CodeEdit |  |
| codeeditapp/welcomewindow | 21 / 0 / 0 | CodeEdit |  |
| dean151/buttonkit | 26 / 0 / 0 | IceCubesApp |  |
| dimillian/date-acnhevents | 1 / 0 / 0 | ACHNBrowserUI |  |
| dimillian/emojitext | 44 / 0 / 0 | IceCubesApp |  |
| dimillian/swiftuiflux | 10 / 0 / 0 | MovieSwiftUI |  |
| dimillian/swiftuikit | 7 / 0 / 0 | ACHNBrowserUI |  |
| dkk/wrappinghstack | 9 / 0 / 0 | IceCubesApp |  |
| duemunk/crookedtext | 5 / 0 / 0 | dimeApp |  |
| emergetools/pow | 61 / 0 / 0 | cronica |  |
| ericlewis/date-acnhevents | 1 / 0 / 0 | ACHNBrowserUI |  |
| evgenyneu/keychain-swift | 6 / 0 / 0 | IceCubesApp |  |
| fatbobman/isscrolling | 2 / 0 / 0 | dimeApp |  |
| flight-school/anycodable | 4 / 0 / 0 | CodeEdit |  |
| frizlab/fseventswrapper | 3 / 0 / 0 | CodeEdit |  |
| ggruen/cloudkitsyncmonitor | 1 / 0 / 0 | dimeApp |  |
| gonzalezreal/attributedtext | 7 / 0 / 0 | macai |  |
| groue/grdb.swift | 164 / 0 / 0 | CodeEdit |  |
| groue/semaphore | 1 / 0 / 0 | CodeEdit |  |
| hackiftekhar/iqkeyboardmanager | 31 / 0 / 0 | Twitimer-iOS |  |
| jathu/uiimagecolors | 5 / 0 / 0 | ACHNBrowserUI |  |
| johnsundell/collectionconcurrencykit | 1 / 0 / 0 | CodeEdit |  |
| johnsundell/ink | 36 / 0 / 0 | edhita |  |
| kaishin/gifu | 10 / 0 / 0 | IceCubesApp |  |
| kean/nuke | 65 / 0 / 0 | IceCubesApp, cronica |  |
| kishikawakatsumi/keychainaccess | 9 / 0 / 0 | macai |  |
| mattmassicotte/queue | 1 / 0 / 0 | CodeEdit |  |
| mergesort/bodega | 8 / 0 / 0 | IceCubesApp |  |
| mgriebling/swiftmath | 21 / 0 / 0 | macai |  |
| mtynior/colorizeswift | 1 / 0 / 0 | OpenFind |  |
| nicklockwood/lrucache | 1 / 0 / 0 | IceCubesApp |  |
| onevcat/kingfisher | 98 / 0 / 0 | github-contributions-ios, NYTimes-iOS, Twitimer-iOS |  |
| pod:Blueprints | 20 / 0 / 0 | Jotify |  |
| pod:Charts | 140 / 0 / 0 | Expenso-iOS |  |
| pod:FirebaseFirestoreSwift | 16 / 0 / 0 | Jotify |  |
| pod:lottie-ios | 130 / 0 / 0 | Expenso-iOS |  |
| pod:Pageboy | 25 / 0 / 0 | Jotify |  |
| pod:SPIndicator | 13 / 0 / 0 | Jotify |  |
| pod:SPPermissions | 32 / 0 / 0 | Jotify |  |
| pod:SQRichTextEditor | 5 / 0 / 0 | Jotify |  |
| pod:SwiftMessages | 31 / 0 / 0 | Jotify |  |
| pod:ViewAnimator | 7 / 0 / 0 | Jotify |  |
| raspu/highlightr | 5 / 0 / 0 | macai |  |
| revenuecat/purchases-ios-spm | 928 / 0 / 0 | IceCubesApp |  |
| rrroyal/commonskit | 13 / 0 / 0 | Harbour |  |
| rrroyal/indicatorskit | 7 / 0 / 0 | Harbour |  |
| rrroyal/keychainkit | 2 / 0 / 0 | Harbour |  |
| rrroyal/networkkit | 4 / 0 / 0 | Harbour |  |
| rrroyal/portainerkit | 54 / 0 / 0 | Harbour |  |
| scinfu/swiftsoup | 62 / 0 / 0 | IceCubesApp, github-contributions-ios, NYTimes-iOS |  |
| sdwebimage/sdwebimageswiftui | 10 / 0 / 0 | ACHNBrowserUI |  |
| sfsafesymbols/sfsafesymbols | 72 / 0 / 0 | IceCubesApp |  |
| simibac/confettiswiftui | 5 / 0 / 0 | dimeApp |  |
| sindresorhus/defaults | 15 / 0 / 0 | Gifski, pika |  |
| sindresorhus/dockprogress | 2 / 0 / 0 | Gifski |  |
| sindresorhus/extendedattributes | 8 / 0 / 0 | Gifski |  |
| sindresorhus/keyboardshortcuts | 11 / 0 / 0 | pika |  |
| sindresorhus/launchatlogin | 3 / 0 / 0 | later, pika |  |
| siteline/swiftui-introspect | 61 / 0 / 0 | IceCubesApp, OpenFind, edhita, dimeApp, CodeEdit |  |
| soffes/hotkey | 6 / 0 / 0 | later |  |
| stephencelis/sqlite.swift | 37 / 0 / 0 | IceCubesApp |  |
| sventiigi/youtubeplayerkit | 44 / 0 / 0 | cronica |  |
| telemetrydeck/swiftsdk | 29 / 0 / 0 | IceCubesApp, GoCycling |  |
| thecoolwinter/swiftterm | 49 / 0 / 0 | CodeEdit |  |
| thoughtbot/curry | 1 / 0 / 0 | OpenFind |  |
| timbersoftware/swiftuirefresh | 1 / 0 / 0 | Twitimer-iOS |  |
| twostraws/codescanner | 3 / 0 / 0 | foqos |  |
| weichsel/zipfoundation | 21 / 0 / 0 | CodeEdit |  |
| wishkit/wishkit-ios | 99 / 0 / 0 | IceCubesApp |  |
| wishkit/wishkit-ios-shared | 12 / 0 / 0 | IceCubesApp |  |
| yusukehosonuma/flatten | 3 / 0 / 0 | OpenFind |  |
| yusukehosonuma/shlist | 3 / 0 / 0 | OpenFind |  |
| yusukehosonuma/swiftprettyprint | 15 / 0 / 0 | OpenFind |  |
