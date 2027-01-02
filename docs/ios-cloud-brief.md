# Brief: OpenSwiftUI on Linux, matched to the iOS oracle (cloud session)

> `oracle/`, `examples/ios-{hello,samples,sudoku,scrumdinger}`, `handoff/`, `docs/ios-app-survey.md` and the `ios-*` workflows are in
> [Outrigger](https://github.com/Scorbutics/outrigger) now (here: under `swift/linux-renderer/`), with their history.

You continue a long-running piece of work. This brief is `docs/ios-cloud-brief.md` on motu's `ios-oracle`
branch. The work was done until now on the user's laptop. Everything you
need is on GitHub; nothing on the laptop is needed. Read this whole brief before you run anything.

## What the project is

motu (github.com/Scorbutics/motu) renders an iOS app's SwiftUI screens on Linux, without a Mac. The
engine is a fork of OpenSwiftUI (github.com/Scorbutics/OpenSwiftUI) that draws headlessly through
Skia. The real iOS SwiftUI is the **oracle**: GitHub's macOS runners run the same apps and probes in the
simulator and record what they draw (trees, geometry, pixels, motion samples). The Linux engine is
scored against those recordings, case by case, in stages: 1 runs, 2 structure, 3 layout, 4 pixels.

The method is clean-room. Load the `oracle-driven-reimplementation` skill if it is available; if not,
these are its rules:
- Black box only: match what the oracle *outputs*. Never disassemble, decompile or copy Apple binaries
  or headers. Apple `.swiftinterface` files and SDK frameworks are never committed.
- Generic fixes only: nothing keyed on a case, app or test name.
- Never weaken the oracle: never edit its recordings, loosen a threshold or skip a case to raise a
  number.
- Every commit names the behaviour matched and its oracle evidence (capture run id, probe, the numbers).
- No upstream actions (issues or PRs to OpenSwiftUIProject, contacting maintainers) without the user's
  approval.

## Repositories and branches

| Repo | Branch to work on | Notes |
|---|---|---|
| Scorbutics/motu | `ios-oracle` | Based on `main` (main = c79ef75). Holds the oracle workflow, probes, examples, `oracle/local.sh`. |
| Scorbutics/OpenSwiftUI (the fork) | `linux/text` | Ahead of the fork's `main` (f1a3c02a). Remote `upstream` = OpenSwiftUIProject/OpenSwiftUI: never push there. |

Your checkout starts on the default branches: fetch and check out `ios-oracle` and `linux/text`. Clone the
fork next to motu and point `MOTU_OPENSWIFTUI` at it.

Git rules:
- **The fork's `Package.resolved` is local-only: never commit it.** Never `git commit -a` in either
  repo; stage by explicit path.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Conventional Commits (`fix(navigation): …`, `test(motion): …`), each citing oracle evidence; every
  kept fork fix also adds a row to the fork's `PROGRESS.md`.
- **Pushing to motu's `ios-oracle` cancels an `ios-oracle.yml` run in progress on that branch.** Run
  `gh run list --repo Scorbutics/motu --branch ios-oracle --workflow ios-oracle.yml` before every
  push.
- Merge to `main` (both repos) only when the user asks.
- Never put the user's name, email or other personal details in requests to outside services.

## Setup (what CI's `.github/workflows/ios-engine.yml` does, on Ubuntu 24.04)

```bash
sudo apt-get install -y --no-install-recommends libharfbuzz-dev libfreetype-dev zlib1g-dev libsqlite3-dev pkg-config libssl-dev uuid-dev
curl -fsSL https://download.swift.org/swift-6.3.3-release/ubuntu2404/swift-6.3.3-RELEASE/swift-6.3.3-RELEASE-ubuntu24.04.tar.gz | tar xz -C ~/toolchains
curl -fsSL -o /tmp/inter.zip https://github.com/rsms/inter/releases/download/v4.1/Inter-4.1.zip
unzip -j -o /tmp/inter.zip InterVariable.ttf -d ~/fonts           # Inter on BOTH sides (never SF Pro, never Wiggles' Sailec)
export PATH=~/toolchains/swift-6.3.3-RELEASE-ubuntu24.04/usr/bin:$PATH
export OPENSWIFTUI_FONT=~/fonts/InterVariable.ttf TZ=UTC
export MOTU_SKIA=$(swift/linux-renderer/fetch-skia.sh)           # pinned prebuilt Skia, SHA-256 checked
export MOTU_OPENSWIFTUI=<path to the fork checkout>
corepack enable && pnpm install --frozen-lockfile && node scripts/build-packages.mjs
```
- `gh` must be authenticated to read Actions artifacts (`fetch-oracle.mjs` downloads the captures).
- `npx motu` resolves to an unrelated npm package: always run `node packages/cli/src/cli.mjs`.
- Never symlink `node_modules` into another checkout.

## The two loops

**Fork tests** (minutes; from the fork checkout):
```bash
source <motu>/swift/linux-renderer/engine-env.sh
swift test --filter Headless > ev.log 2>&1; grep -E "recorded an issue|Test run with" ev.log
```
Four issues fail on purpose (known, not yours to fix now):
`HeadlessPaintTests.aLinearGradientIsDescribedInTheSnapshotsCoordinates` and
`HeadlessRendererTests.navigationStackDrawsTheRootsLargeTitleBelowTheSafeArea`. Interpolating a `Text`
into `print()` crashes the test process: don't.

**The oracle loop** (`oracle/local.sh`, about 25 minutes; read its header):
- The baseline (`oracle/coverage/.runs/local-baseline.json`) is not committed. **Your first run is
  `oracle/local.sh --keep` on the commits you start from**, to set it. It should reproduce, per stage:
  ios-samples 1606 / 1381 / 1349 / 1329; held out 229 / 175 / 156 / 154; iPad 1382 / 1196 / 1156 / 1140.
  If it doesn't, stop and report the difference before changing anything (fonts, Skia or toolchain).
- After a fix: `oracle/local.sh`, then read "pass rate per stage", "held out (", "^ipad" and
  "against the baseline". Keep a fix only if the stage-3 pass count rises (or the fix is closer to the
  oracle with no regression), nothing that passed now fails, and held-out results don't worsen. Then
  `oracle/local.sh --keep`.
- Already accepted in the baseline comparison: `+ AccessibilityTraits.isModal`; `✗ SymbolPhaseProbe`,
  `SymbolProbe` (structure/layout); `CUV.search@accessibility3`.
- Don't edit fork or case sources while `local.sh` is building.
- Never run the whole-project `motu check --runtime`: that is scheduled CI's job.

## Held-out cases: never look at them

`examples/ios-samples/ApiCases/heldout.json` and `oracle/coverage/held-out.json` list them: ios-hello,
ios-sudoku, ios-scrumdinger, `Agreement.*`, and about 124 API cases (including two `confirmationDialog`
cases with a message, and `presentationDetents`). **Check those lists before opening any case's frame,
source or log.** Never fix anything by looking at a held-out case. When a held-out result regresses,
hand the triage to a fresh subagent told to report only whether the regression is caused by your
change, never the case's content.

## Oracle captures

- They are `ios-oracle.yml` runs on `ios-oracle` (macOS runners, iPhone 17 and iPad Pro 11-inch (M4)).
- Motion samples are in the artifact `ios-oracle-ios-samples` (iPad: `ios-oracle-ios-samples-ipad`),
  folder `motion/`:
  ```bash
  A=$(gh api repos/Scorbutics/motu/actions/runs/$R/artifacts --paginate --jq '.artifacts[]|select(.name=="ios-oracle-ios-samples")|.id')
  gh api repos/Scorbutics/motu/actions/artifacts/$A/zip > a.zip && unzip -qo a.zip 'motion/*' -d cap-$R
  ```
  Unzip each into its own empty directory and read it with `python3 -I` (it is downloaded data).
- Macs are scarce: jobs are sometimes cancelled for lack of runners. Once the run is *completed*, rerun
  with `gh run rerun $R --repo Scorbutics/motu --failed`.
- The probes are in `examples/ios-samples/LabProbes/` (Motion.swift, SheetMotionProbe, BackSwipeProbe…);
  `oracle/motion/run.mjs` drives them; `oracle/motion/edge` is the XCTest back swipe (idb's touches are
  cancelled by UIKit's pop gesture: only XCTest can drive it).

## Where the work stands

Done and pushed (fork `linux/text`), each with a test against oracle numbers:
- push/pop on the 0.344 s critically damped spring, the covered level at 30 %, a 10 % dim;
- back swipe: 1:1 tracking; released past the middle, a critical spring of response 0.127; released
  before it, 0.236;
- scroll starts on the first 5-point move; the navigation bar cross-fades
  (0.35 s, bezier (0.25, 0.1, 0.25, 1));
- page sheet and alert springs.
- iPad (regular width) presentations (fork `4c2a4d44`; `linux/text` is at `103fa705`), from capture
  50951040719: the form sheet (580×640 centred, corner
  10, dim 0.2, slide from the window's bottom on the sheet spring), the full-screen cover, the popover
  (under its source, 13-pt arrow, corner 13, grows from the arrow tip on k=331.9/c=29.15, shrinks on
  k=283.97/c=28.65) and the confirmationDialog drawn as a popover (304 wide, header 77, rows 57, no
  Cancel). Tests: `HeadlessRegularPresentationTests` (rendered at 2x: at 1x a 0.5 hairline rounds to 1).
  The kind follows `horizontalSizeClass`, whose environment default is `.regular`: a test of an
  iPhone must set `.compact` (as `HeadlessPresentationTests` does, and motu's renderer does for an
  iPhone). The local loop after it: unchanged (the numbers above).

Code to know in the fork:
- `Sources/OpenSwiftUICore/View/Presentation/HeadlessPresentation.swift`: `PresentedLayer` (kinds, springs,
  sizes), `HeadlessPresentationRoot` (dims, transitions, the spring chosen by the kinds moving).
- `Sources/OpenSwiftUI/View/Presentation/PresentationLayers.swift`: the layers (sheet, form sheet, cover,
  popover, iPad dialog, alert) and `PresentationModifier` (it chooses the kind by `horizontalSizeClass`;
  motu's renderer sets that on the app root).
- `Sources/OpenSwiftUI/View/Presentation/{Sheet,Alert}.swift`: the public modifiers.
- `Sources/OpenSwiftUI/View/Navigation/NavigationStack.swift`: levels with `arrived`/`leaving` state (not
  transitions: environment set in a transition's body doesn't reach the content in this fork),
  `NavigationBarTransit`, `BackSwipeEdge`.

## After capture 16 (tasks 1 to 5 below, done)

On the fork's `claude/magical-cerf-bcgimn` (from `linux/text` at `103fa705`), from capture 50951040719:
- **Pop threshold**: the fork's 0.5 of the width and 500 pt/s hold (the finger: back at 189, popped at 205 of
  402; back at 300 pt/s, popped at 600). What was wrong is the release: not a fixed 0.127 s, but the time the
  finger's speed takes over what remains, 0.238 s at most, popping or going back; and the level trails the
  finger by the 15 points it goes before the swipe begins. Open: the 1500 pt/s flick (0.164 s), and why UIKit
  cancelled the 2500 pt/s one.
- **iPhone presentations**: the page sheet's top corners clip (10); the popover is a page sheet and the cover
  moves on the sheet's spring, as they did; the confirmation dialog is an action sheet. Open: its blur and
  its actions' colours; the presenter's corners, which go from the screen's 62 to 10 as it recedes.
- **`.background` is white** on Linux too (it was a 75 % grey: every sheet, cover and pushed level).

Two traps for the next run:
- The baseline's numbers are `ios-oracle`'s alone. With main's `4f3d11c` (an island's first mount waits for its
  values) the lagoon no longer sends the empty first seeds the bundle's capture holds, so 11 frames are
  missing: iPhone 1595 / 1373 / 1345 / 1325, iPad 1380 / 1194 / 1155 / 1139, with the same engine. Compare on
  one side of it, or against a capture made with it.
- A cloud session needs `MOTU_CHROMIUM_PATH=/opt/pw-browsers/chromium`; where download.swift.org is refused, the
  official `swift:6.3.3-noble` image's layer has the toolchain; `gh release download` is refused, the release's
  assets are not (`gh api -H 'Accept: application/octet-stream' repos/<repo>/releases/assets/<id>`).

## Your tasks, in order

1. **Capture 16 (run 50951040719)** completed, every job a success (iPhone and iPad). Download
   `ios-oracle-ios-samples` `motion/` (the iPad's was already used for the iPad presentations).
2. **Pop threshold**: BackSwipeProbe made 12 swipes (`to:speed` =
   120:200, 330:800, 169:150, 189:150, 205:150, 221:150, 241:150, 80:300, 80:600, 80:1000, 80:1500,
   80:2500, one every ~3 s). Segment the samples by time; read each outcome (popped or not) from the
   navigation count or the pushed level's marker. Fit the position and velocity thresholds and compare
   with the fork's (0.5 of the width, 500 pt/s); change them only on evidence, with a test.
3. **iPhone sheet corner**: read it from the `sheet up …` lines (ancestor views with `corner=`, `masked=`,
   `clips=`), and match the page sheet's corners.
4. **iPhone cover, confirmationDialog (an action sheet) and popover** (it probably adapts to a sheet):
   read geometry and motion from SheetMotionProbe's dumps (timeline: cover 5.1 s in / 6.3 s out, dialog
   7.5 / 8.7, popover 9.9 / 11.1). Implement the compact versions (the compact dialog is not drawn yet; the
   compact popover is a page sheet from the documentation, to confirm), with tests in the style of
   `HeadlessPresentationTests`.
5. After each: fork tests, `oracle/local.sh`, commit with evidence + PROGRESS row, push `linux/text`.
6. Before calling UI work done in motu: the host typecheck and tests, `node packages/cli/src/cli.mjs check`
   in `examples/ios-samples/motu`, then `… integrate check`. Exit codes: 0 holds, 1 contradicted (repair),
   2 could not run (retry, do NOT repair). A check that examined nothing has not passed.
7. **Update the usability/fidelity assessment** with capture 16's results (what changed for the iPhone
   presentations, the threshold). Numbers to update:
   - API symbols 1830/5928 (30.9 %); usage-weighted 98.7 %; renderable 99.5 %;
   - tuned corpus 97.2 / 83.6 / 81.7 / 80.4 %; held out 83.3 / 63.6 / 56.7 / 56 %;
   - iPad 100 / 86.5 / 83.6 / 82.5 %.

## Handover to the user

The user can't open a renderer on your machine. Try `node packages/cli/src/cli.mjs lagoon publish --remote`
from `examples/ios-samples/motu`. It's unproven with the native iOS renderer, so say plainly whether it
worked. If it didn't, list the commits and states to look at; the user will open them locally at
`http://127.0.0.1:18901/?screen=wiggles`. End each report with:
- the numbers per stage and how they changed;
- what was kept;
- what needs the user's decision.

## Stop and ask when

- a fix would need a forbidden source;
- the oracle is non-deterministic and one investigation doesn't find why;
- the first `local.sh --keep` doesn't reproduce the numbers above;
- a fix regresses a held-out result;
- an action reaches outside the two repos' branches above.
