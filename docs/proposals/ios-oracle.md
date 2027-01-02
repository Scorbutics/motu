# iOS oracle: implementation of step 1

> `oracle/`, `examples/ios-{hello,samples,sudoku,scrumdinger}`, `handoff/`, `docs/ios-app-survey.md` and the `ios-*` workflows are in
> [Outrigger](https://github.com/Scorbutics/outrigger) now (here: under `swift/linux-renderer/`), with their history.

Companion to the plan **"motu for iOS without a Mac"**
(https://claude.ai/artifact/URxSXv8teyBo6nQ5wx1JTW). The plan has three steps. Step 1 is a CI pipeline
that renders every declared state in the iOS Simulator and publishes a static iOS lagoon. Step 2 is
OpenSwiftUI on Linux, in a fork. Step 3 is an agent loop that brings that engine level with the oracle.
This note covers step 1: what is built, where each part is checked, and what is still open.

## The shape

The iOS renderer speaks the same NRP as the Android one. So an iOS island is an ordinary
`nativeElement({ platform: 'ios', target: 'SettleKit.BalanceList' })`. Its region, ownership, seeds,
evidence, flows, `motu check` and `integrate check` all work unchanged.

```
 macOS runner (ios-oracle.yml)                                      the published lagoon
 ┌───────────────────────────────────────────────────────────┐     ┌────────────────────────────────┐
 │ motu check --runtime (Playwright, the lagoon)             │     │ the same lagoon page, plus the │
 │   │ NRP over ws://127.0.0.1:8787                          │     │ recording as a JSON <script>   │
 │   ▼                                                       │     │                                │
 │ iOS Simulator: MotuLagoon.app (motu/ios, XcodeGen)        │ ──► │ RecordedSocket answers each    │
 │   MotuRenderer (swift/): mount by name (generated         │     │ request the checks made with   │
 │   registry), settle, frame + accessibility tree + layers  │     │ what the Simulator answered.   │
 │   Recorder → MOTU_RECORD (JSON lines)                     │     │ Anything else: "not recorded". │
 └───────────────────────────────────────────────────────────┘     └────────────────────────────────┘
```

**One departure from the plan: a replayed lagoon instead of a separate slideshow.** The plan's step 1
publishes "a static slideshow lagoon with an inspect view". Here the published page is the ordinary
lagoon instead. Every declared state stays at its own URL, the flows stay in the lagoon, and a reader
uses the same page as for Android. Each answer still carries the oracle's layers (`inspect`,
`environment`), so the plan's per-state data is in the recording. An inspect panel that shows them is
still to do (below).

## Where things are

| Part | Path | Checked by |
| --- | --- | --- |
| Example app (Settle balances, SwiftUI) | `examples/ios-hello/` (`Package.swift`, `App/project.yml`) | ledger tests on Linux; the app builds with no motu (macOS CI) |
| NRP v0 on the Swift side: seeds through Codable, outputs encoded, the recorder | `swift/Sources/MotuProtocol` | `swift test` (Linux, Docker `swift:6.0-jammy`) |
| Registry generator (SwiftSyntax): islands and roots mounted by name | `swift/Sources/MotuRegistryCore`, `motu-ios-registry` | `swift test` (Linux) |
| Renderer: WebSocket server, slots and screens, settle, capture, accessibility tree, view/layer tree, environment | `swift/Sources/MotuRenderer` | macOS CI only (the first compile of this code is CI's) |
| Lagoon host app, renderer script, targets | `examples/ios-hello/motu/ios/` | macOS CI |
| motu project: 3 islands, region `balances` with the app's root, evidence, 3 flows | `examples/ios-hello/motu/` | `motu check`, `motu integrate check` (any OS) |
| Static checks for Swift sources: props-match, composed/placed/read with trailing closures | `packages/cli/src/lib/native-swift.mjs` | `packages/cli/test/native-swift.test.mjs` |
| What a native verdict depends on, for a Swift app | `packages/cli/src/lib/native-inputs.mjs` | `packages/cli/test/native-inputs.test.mjs` |
| Recording → replay | `packages/native/src/recorded.ts`; `motu lagoon publish --native-recorded` | `packages/native/test/recorded.test.mjs` |

## Decisions

- **Mount by name** comes from a generated registry. Swift cannot look a view up by name at runtime.
  `motu-ios-registry` reads the app's sources with SwiftSyntax and writes
  `motu/ios/Generated/Registry.generated.swift`. Values are decoded from the seed by the type the view
  declares, using the app's own default when the seed leaves one out. Each closure is reported as an
  event named after its parameter. The registry imports the app with `@testable import`, so the app
  needs no `public` and no edit.
- **A root** is a generic view whose closures return its own generic parameters
  (`@ViewBuilder picker: () -> Picker`). Each such closure is a place. The renderer composes the root
  once per page, at the device's size, and fills each place with the island mounted there. A slot in a
  screen answers with the whole screen, plus `at` and `places`, as the Android renderer does.
- **The accessibility tree** stands for Compose semantics: the elements VoiceOver would stop on. A tap
  is VoiceOver's activation (`accessibilityActivate`), so no touch events are synthesized.
- **The replay key** is the state of the slot that asks: its target, its seed and keys merged, the taps
  it took, its screen, and what the other slots of that screen hold. It is not the path that led there:
  a viewer that changes the seed key by key reaches the same state, and gets the same answer, as one
  that sends it at once. When two answers exist for one state, the first recorded is kept.
- **The replay keeps the recorded pace.** It answers after the `ms` the Simulator took (at most 1 s).
  Instant answers make the lagoon send its keys one at a time, and those intermediate states were never
  recorded. A miss answers `not-recorded` and logs it at `console.debug`.
- **Every declared state is crawled.** The checks visit only what they assert. Once they have run, CI
  opens every address from `motu lagoon states` against the live renderer while it records
  (`motu/ios/crawl.mjs`). A state that errors or never settles fails the run.

## Open, in order

1. **The published lagoon replays every state.** The first green run renders and records. Replay
   still misses the states only a person opens; the crawl is meant to close that gap.
2. Determinism acceptance from the plan: two runs on one runner image give identical structure and
   layout data. Compare two recordings' `semantics` and `inspect`.
3. Acceptance from the plan: a deliberately broken state fails the run.
4. The lab-build rewrite (step 1, item 3): open fonts for system text styles, and `Image(systemName:)`
   mapped to an open icon set. Neither is done; frames use San Francisco and stay in CI as comparison
   data only.
5. The internal layers: the SwiftUI debug tree (`_ViewDebug`), the display list
   (`SWIFTUI_PRINT_TREE`) and update causes. Today the recording holds the accessibility tree, the
   UIKit layer tree and the environment.
6. An inspect panel in the lagoon for `inspect`, and the per-state bundle as its own file. The schema
   is to be agreed with the Android inspect format first (open question 3 of the plan).
7. Steps 2 and 3 of the plan; step 2 is under way in [ios-engine.md](ios-engine.md). Besides `ios-hello`, the apps of
   [OpenSwiftUI-Samples](https://github.com/OpenSwiftUIProject/OpenSwiftUI-Samples) are the test corpus:
   they are written for OpenSwiftUI, so the same sources build against SwiftUI in the oracle and against
   the fork on Linux, and every state they declare is a comparison the engine must win.
