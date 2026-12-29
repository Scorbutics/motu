# Apple frameworks beyond SwiftUI on Linux

**Status:** proposal, 2026-12-19. Decisions taken with the project owner are marked **Decided**.

## Why

The engine renders SwiftUI: 99.5% of renderable SwiftUI usage passes stage 3. Real apps, though, also
import other Apple frameworks, and those do not exist on Linux. Two held-out apps were added on
2026-12-19. Only 2 of sudo sudoku's 10 islands compile on Linux, and only 4 of Scrumdinger's 13. They
fail on GameKit, UIKit, CoreHaptics, AVFoundation, Speech, asset-catalog colours, ListFormatter and
Observation, not on SwiftUI. "The port runs real apps" is blocked here, not in rendering.

## What apps import

These are counts only, from the 30 open-source apps of `oracle/coverage/apps.txt`, cloned shallowly on
2026-12-19 (no code is stored).

**Per app** (out of 30):

| Framework | Apps |
|---|---|
| UIKit | 20 |
| Combine | 19 |
| WidgetKit | 12 |
| UniformTypeIdentifiers | 12 |
| UserNotifications | 11 |
| CoreGraphics | 10 |
| AppIntents | 10 |
| StoreKit | 9 |
| AVFoundation | 9 |
| CoreData | 8 |
| WebKit | 7 |
| CryptoKit | 7 |
| Charts | 7 |
| Observation | 5 |
| AVKit | 5 |
| SwiftData | 4 |

Only 3 apps need nothing beyond SwiftUI and Foundation. The tail is long: with 25 frameworks, 13 apps
have every import met.

**Per view file.** An island needs only the files it reaches, and the Linux host leaves out what does not
compile (`prune-linux.mjs`). Of 1,974 view files (`import SwiftUI`, not tests, previews or widgets), 78%
import no other Apple framework. Adding frameworks one at a time, greedily:

| Added | View files covered |
|---|---|
| Combine | 82% |
| UIKit | 85% |
| SwiftData | 87% |
| CoreData | 89% |
| (AppKit, Cocoa: macOS) | 92% |
| UniformTypeIdentifiers, Charts, OSLog, AppIntents, AVFoundation, UserNotifications, AVKit, PhotosUI | 95% |

The count reads each file's own imports, so it is optimistic: a view can reach UIKit through a model
defined in another file. The held-out apps' own counts are the honest measure, below.

## Three kinds, three treatments

**Decided.** An Apple API is one of three kinds, and each is treated differently.

**A. It draws in the app's frame**
- What: UIKit views through `UIViewRepresentable` and `UIViewControllerRepresentable`, CoreGraphics,
  QuartzCore, and Charts, MapKit or WebKit when shown.
- How: this is engine work, scored against the oracle like SwiftUI. It lives with OpenSwiftUI.
- **Decided:** start with an **oracle-sized box**. A UIKit view takes the place and size the oracle
  measured for it, as SF Symbols do today, and its content is not drawn. The most used views (UILabel,
  UIImageView, UIActivityIndicatorView) are drawn later, as usage decides.

**B. It is a device or a service**
- What: GameKit, CoreHaptics, AVFoundation's sessions and players, Speech, CoreLocation,
  UserNotifications, StoreKit, Photos, LocalAuthentication, CoreMotion.
- How: a THIN stub, below. motu controls it through knobs, the same as the Android device.

**C. It is pure computation**
- What: ListFormatter, formatters, asset-catalog colours, UniformTypeIdentifiers, CryptoKit, Observation
  re-exported through SwiftUI.
- How: implemented for real. The output is text or values, so the oracle checks it as API cases.

### B in detail: a stub copies nothing it does not have to

Android runs the real platform in the sandbox, and motu only drives it
(`no second copy`). Linux has no iOS, so a stub is a copy by necessity, and the rule keeps it thin. A
stub may only do three things:

1. **Answer what a knob says.** That covers an authorization state, the Game Center player, a location,
   a recognised transcript, or whether haptics are supported. Whatever the app's behaviour depends on is
   a knob, never an invented answer. Defaults are the Simulator's out-of-the-box answers, measured by
   the oracle (for example haptics unsupported, Game Center signed out).
2. **Record what it was asked**, as a witness: a haptic pattern played, an utterance spoken, a score
   submitted, an audio session category set.
3. **Call back in the order and on the thread iOS documents.** Where the Simulator can do the same
   thing, the oracle checks that order.

## Control: the Android vocabulary, shared

The Android lagoon already has the whole loop:
- `DeviceState` knobs on the bezel;
- `NativeWitness` on every answer;
- the "What happened" panel;
- system sheets drawn by the page, whose answer goes back as the system's answer;
- recordings that replay all of it.

iOS plugs into that loop:
- **Keys:**
  - permissions, location, notifications and clipboard keep Android's names;
  - iOS-only keys sit beside them: `gameCenter`, `haptics`, `audioSession`, `speech`, `storeKit`.
- **Evidence:** a scenario sets device knobs and a flow asserts witnesses with the same keys on both
  platforms. A region's evidence does not depend on which phone it runs on.
- **On the oracle side:** the iOS renderer applies the same knobs through `xcrun simctl` wherever it
  can: location, privacy grant and revoke, push notifications, pasteboard. The stub's behaviour is
  then measured against iOS. Where the Simulator cannot (Game Center sign-in, haptics), the stub is
  marked **unverified** in the score.

## Declarations

**Decided:** stub declarations are **generated** from the pinned SDK, or taken from an open-source
equivalent where one exists. Apple's files themselves are never committed.

- **Swift frameworks** (Combine, SwiftData, Charts, AppIntents) ship a `.swiftinterface`, as SwiftUI does.
- **Objective-C frameworks** (UIKit, AVFoundation, CoreData, GameKit…) get theirs from
  `swift-synthesize-interface`, the Swift interface the compiler synthesizes for a Clang module (Swift
  6.1 and later).
- **Generation runs in the oracle's macOS job:**
  1. The interfaces become an artifact, as `sdk-interfaces` is today.
  2. A generator keeps only the symbols the mined apps use, weighted as for SwiftUI (extending the `tags`
     tool to other modules).
  3. It writes Swift stub sources whose bodies follow the B rule. For kind A, a box.
  4. Those generated sources are committed. They are motu's, MIT.

## Open-source equivalents

Checked 2026-12-19.

| Framework | Equivalent | Licence | State | Use |
|---|---|---|---|---|
| Combine | [OpenCombine](https://github.com/OpenSwiftUIProject/OpenCombine) | MIT | active | Use as Combine on Linux. It covers the top framework by view files. |
| Observation | the Swift toolchain's own, and [OpenObservation](https://github.com/OpenSwiftUIProject/OpenObservation) | — / MIT | already a dependency of the fork | Re-export it through the `SwiftUI` module (kind C), as SwiftUI does. |
| CoreGraphics, QuartzCore | [OpenCoreGraphics](https://github.com/OpenSwiftUIProject/OpenCoreGraphics) (shims) and [Silica](https://github.com/PureSwift/Silica) (Cairo) | MIT | already a dependency of the fork | Extend it where apps need it. |
| UIKit | [UIKit-cross-platform](https://github.com/OpenSwiftUIProject/UIKit-cross-platform) (the OpenSwiftUI project's fork of flowkey's) | MIT | last change 2026-10 | It draws through SDL2/GL on Android and macOS, not headless on Linux. It is a source for UIView, CALayer and UIFont semantics (UIFont metrics landed 2026-10). It does not do the box. |
| UIKit | [Cacao](https://github.com/PureSwift/Cacao) `uikit-legacy` tag | MIT | Cacao is now a SwiftUI implementation | Reference only. |
| AVFoundation | [PureSwift/Media](https://github.com/PureSwift/Media) | MIT | active, FFmpeg-backed | Playback APIs for kind A and C. The device side (audio session, recording) stays a B stub. |
| Foundation gaps | [SwiftCross](https://github.com/Cocoanetics/SwiftCross) | MIT | active, small | Check it against ListFormatter and similar before writing our own. |
| SwiftData, CoreData | none found | — | — | `@Model` is a macro whose plugin is Apple's. This is the largest kind C item: plan it separately. |
| GameKit, CoreHaptics, Speech, StoreKit, UserNotifications | none found | — | — | B stubs, generated. |

No project draws UIKit views as oracle-sized boxes. That part is ours to write.

## Where it lands

**Decided.** Everything lives in the motu repository: no new repository for now. It can be split one day.

- **Stub modules:** `swift/linux-renderer/Sources/Device/<Framework>/`, one module per framework, named
  as the framework, so `import GameKit` compiles on Linux. Generated sources, plus the knob and witness
  wiring by hand.
- **Control:**
  - the protocol and `DeviceState` keys, shared with Android, in `@motujs/native-islands`;
  - the bezel, panel and system sheets, shared;
  - the iOS renderer's `simctl` knobs.
- **Kind A** (boxes, then views) lives in motu's `SwiftUI` shim (`UIKitHosting.swift`), not in the
  fork: UIKit exists on Linux only as motu's stub, so the engine cannot name it. The fork guards its
  Apple-only paths with `canImport(Darwin)` as well, so a stub module in the same build does not turn
  them on.
- **Kind C:** a small additions module beside the stubs, upstreamed where it fits (swift-corelibs,
  OpenSwiftUI).

## How it is measured

- **Held-out apps whose islands all compile on Linux.**
  - Today: sudo sudoku 2 of 10, Scrumdinger 4 of 13 (`prune-linux.mjs --why` lists each cause).
  - This is the headline number for this work, reported by the dashboard beside the stages.
- **The usual stages for what then renders**, and behaviour (frames reached by taps) for what then plays.
- **Per stub:** verified against the Simulator, or unverified.

## Order of work

1. **Combine through OpenCombine; Observation re-exported.**
   - Cheap, and it covers the top two view-file gaps.
   - It also fixes Scrumdinger's Observation cause.
2. **The declaration generator in the oracle job**, with UIKit as boxes.
   - Then measure the held-out apps again.
3. **B stubs, in the held-out apps' order:** GameKit, CoreHaptics, AVFoundation (session), Speech.
   - Then the mined apps' order: UserNotifications, StoreKit, AppIntents.
4. **Kind C:**
   - UniformTypeIdentifiers, ListFormatter, asset-catalog colours;
   - CoreData and SwiftData planned on their own.
5. **The first UIKit views drawn**, by usage: UILabel, UIImageView, UIActivityIndicatorView.

## Status (2026-12-20)

| Step | State |
|---|---|
| 1. Combine, Observation | Done. OpenCombine is the `Combine` product, built as module `MotuCombine`; app targets say `-module-alias Combine=MotuCombine`, so OpenCombine's own `#if !canImport(Combine)` parts stay on. Linux hosts import Observation implicitly, as iOS's Foundation does (capture 50452086569 compiled `FoundationObservation` on iOS). |
| 2. Generator | Done. Job `interfaces` writes `sdk-frameworks` (the pinned Xcode's synthesizer); `swift/linux-renderer/stubs/generate.mjs` generates, compiles and drops what does not compile, a report per framework in `swift/linux-renderer/stubs/<F>.json`. Rules: whole under 120 types; a used method's overloads; whole protocols, an Objective-C requirement with a default; a kept type's own constants; Objective-C main actor as `@preconcurrency`. UIKit: 378 types, 1589 members. |
| 3. B stubs | Done. GameKit, CoreHaptics, Speech, UserNotifications generated whole; StoreKit, AppIntents, AVFAudio cut to use plus `keep`. Behaviour and witnesses for Game Center, haptics, notifications, speech recognition, the audio session, player and speech synthesis, the clipboard (`AppleStubsTests`, 6 tests). Knobs: `MotuProtocol.DeviceKnobs`, the Android keys plus the iOS ones. The oracle's side: `oracle/knobs.json`, a device probe recorded under each knob setting; the iOS renderer applies the clipboard in the app; `record-cases.mjs` grants a permission `simctl privacy` has (the microphone) on the Simulator, and the renderer counts it applied only when the device answers it (`DevicePermissions`). Game Center, haptics and speech recognition have no `simctl` setting: scored **unverified**, as this proposal decided. |
| 4. Kind C | Done. UniformTypeIdentifiers generated; ListFormatter (`AppleAdditions`); asset-catalog colours read by the fork from `.xcassets`. CoreData (with `NSFetchedResultsController`, and `@objc(Name)` classes through a build-time rewrite) and SwiftData built as in-memory stores, agreeing with the oracle line for line ([ios-coredata-swiftdata.md](ios-coredata-swiftdata.md): its status). |
| 5. UIKit drawn | Done. UILabel, UIImageView, UIActivityIndicatorView drawn through `UIViewRepresentable`; any other view an oracle-sized box. SwiftUI re-exports UIKit, with `Image(uiImage:)` and `Color(uiColor:)`. Read by accessibility as iOS reads them (capture 50498880821): the spinner "In progress", no element for an image view, a symbol `UIImage` labelled in lowercase (the fork's `Image(_uiImageSystemName:)`). UIKitProbe passes every stage (capture 50530839776): a label's element is bounded by its whole frame, as iOS bounds a UIKit view (an accessibility content shape over the frame; the engine otherwise bounds an element by what it draws). Code: `swift/linux-renderer/Sources/Device/UIKit` (the generated stub and its behaviour) and `Sources/SwiftUI/UIKitHosting.swift` (the drawing). |

### Against the oracle (capture 50465953533, local loop on `1d8237c`)

- **UIKitProbe** — the label takes the width it is offered and a system symbol takes the tint, as the oracle draws them (`6a7ef40`).
- **DeviceProbe** (capture 50474500631) — the stubs' defaults (signed out of Game Center, no haptics, speech and microphone permission not determined) are the Simulator's. Two knobs are applied on both sides and verified: the clipboard (in the app) and the microphone (`simctl privacy grant`, and the device then answers "granted"): `device knobs: 2 of 5 verified`, both passing structure. Their layout, like the probe's own frame, differs by bold text alone: a bold label measures 1–1.4 pt wider on Linux than iOS ("clipboard" 78.7 against 77.3), an engine text gap, not a stub's. Game Center, haptics and speech permission have no `simctl` setting and stay unverified.
- **ListFormatterProbe, AssetColorProbe** — the oracle's frames show the CLDR list patterns and the catalog's light and dark colours, which the Linux side reproduces.
- **Whole corpus** — stage 3 1326 → 1343, usage-weighted 98.2% → 98.4%, nothing that passed fails.

### Held-out apps (counts only)

They now build against the stubs: ios-hello all islands; ios-scrumdinger 11 of 13 islands, the root builds; ios-sudoku 5 of 10 islands, the root does not. What still stops them, deliberately not stubbed because only held-out apps use it: `AVAudioEngine`, `AVAudioApplication`, `AVAudioPlayer.currentTime`, `UINavigationBar.titleTextAttributes`, `NSAttributedString.Key.foregroundColor`. They stay unstubbed (decided 2026-12-20): stubbing what only the held-out apps use would fit the work to the apps that test it. Also an engine gap, not a stub, and closed in the fork since (`a189c9df`, `b21cc8d9`): `keyframeAnimator` and the four keyframes. Every line of `LabProbes.KeyframeCurvesProbe` and `KeyframeAnimatorProbe` is the oracle's, on iPhone and iPad (capture 50554241607). `phaseAnimator` was missing too and is in the fork (`92a17502`): triggered once the view has appeared, an animator goes through the oracle's phases for every curve tried. One difference is left as it is and shows in `PhaseAnimatorProbe`, which therefore fails structure: on iOS a linear or ease animator triggered *as its view appears* can stay at its second phase. `PhaseAnimatorAppearProbe` (capture 50570961671) shows a race rather than a rule: animators in the view from the start stay there on both devices, those put in later stay on the iPad and go through on the iPhone, with UIKit's animations off; with them on, both devices leave them there. Springs always go through. The fork goes through every time.
