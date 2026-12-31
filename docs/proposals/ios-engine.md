# iOS engine on Linux: step 2

> `oracle/`, `examples/ios-{hello,samples,sudoku,scrumdinger}`, `handoff/`, `docs/ios-app-survey.md` and the `ios-*` workflows are in
> [Outrigger](https://github.com/Scorbutics/outrigger) now (here: under `swift/linux-renderer/`), with their history.

Step 2 of [motu for iOS without a Mac](https://claude.ai/artifact/URxSXv8teyBo6nQ5wx1JTW): bring
[OpenSwiftUI](https://github.com/OpenSwiftUIProject/OpenSwiftUI) to Linux in a fork, so the app's own
SwiftUI sources render without Apple's frameworks, and compare what they render with the oracle
(step 1, [ios-oracle.md](ios-oracle.md)).

- Fork: [Scorbutics/OpenSwiftUI](https://github.com/Scorbutics/OpenSwiftUI), branch `linux/text`.
- Toolchain: Swift 6.3.3 (what upstream's Ubuntu CI uses), Compute as the attribute-graph backend.
- Lab font: Inter (`InterVariable.ttf`, SIL OFL), set with `OPENSWIFTUI_FONT`.

## Where upstream stood on Linux

The stdout renderer runs: a view graph with no window, asked for its display list and layout
(`StdoutRendererHost`). It draws colours only. Any `Text` stopped the program: fonts resolved
through CoreText, and the non-Darwin branch was `_openSwiftUIPlatformUnimplementedFailure()`. Every
island of `ios-hello` has text, so none could render.

## What the fork adds (branch `linux/text`)

Text on Linux, at the places upstream left for it (detail in the fork's `Docs/LinuxText.md`):
font traits in `CTFontDescriptor`/`CTFont`, the iOS text-style sizes, `DefaultFontDefinition` and
the font cache, `bold`/`italic`/`fontWeight`, faces through HarfBuzz (a variable font on its `wght`
axis), and word-wrapped layout with line limits behind `measured(…)`. Also the public
`accessibilityLabel(_:)` overloads, which `SettlePlan` uses and which the structure match reads.

## First island against the oracle

`BalanceList` as Ben, the sample group, iPhone 16 Pro width (402 pt). Oracle: SwiftUI on the
iOS 18.5 Simulator, SF Pro, @3x (CI run 49738499770). Linux: the fork, Inter, stdout host at @1x.

| Line | Oracle (x, y, w, h) | Linux (x, y, w, h) |
| --- | --- | --- |
| Ana is owed €212.06 | 16, 12.33, 157.67, 20.33 | 16, 12, 168, 21 |
| Ben (you) owes €92.29 | 16, 57.00, 189.00, 20.33 | 16, 58, 193, 21 |
| Chloé owes €23.09 | 16, 101.33, 146.67, 20.33 | 16, 104, 157, 21 |
| Dev owes €96.68 | 16, 146.33, 133.33, 20.33 | 16, 150, 141, 21 |

The structure is the same and so are the layout rules (padding, divider, stacking). The rest:

- **Scale.** The stdout host renders at 1x, so heights round to whole points and the divider is 1 pt
  instead of 1/3. A motu host renders at the device's scale.
- **Font.** Inter is 2 to 7% wider than SF Pro on these strings. The plan's answer is the lab build:
  the oracle renders with the same open font, so widths become comparable.

## The motu host on Linux

The islands now render in the lagoon on Linux, from the app's own sources, with no Simulator.

- **In the fork** (`Docs/LinuxHeadless.md`): `_HeadlessRenderer`, a view graph with no window at a
  width, scale and safe area, which returns its display list as data (`_HeadlessSnapshot`: fills
  and their outlines, text runs where the layout set them, opacity, in root coordinates). Also the
  views the screen needed, in their iPhone look at rest: `ScrollView`, `NavigationStack` with
  `navigationTitle` (large title), `sheet` and `presentationDetents` (not presented: unchanged),
  `ShareLink`, and the default, borderless and bordered button styles.
- **In [Outrigger](https://github.com/Scorbutics/outrigger), mounted at `swift/linux-renderer`** (a submodule: `git submodule update --init`; until
  2026-12-29 it was motu's own folder; the comparison with iOS stayed here, `oracle/compare`): the lagoon host API of `swift/` (`MotuIsland`, `MotuRoot`,
  `MotuLagoon(...).run()`), a module named `SwiftUI` that re-exports OpenSwiftUI, NRP v0 on a POSIX
  WebSocket (origins checked as the Android renderer checks them), and MotuRaster: the snapshot
  painted (HarfBuzz and FreeType with the font the engine measured with, PNG through zlib).
- **The host, `examples/ios-hello/motu/linux`**: the same generated registry as `motu/ios`, and the
  app's `SettleKit` linked, not copied. `ios/run-renderer.sh` hands over to it on any machine that is
  not a Mac (or with `MOTU_IOS_ENGINE=openswiftui`).

The recorded lagoon (all 17 states replayed, next to the oracle's) is no longer on the host: CI builds it as a file.

Where the screen's places land, against the oracle (device pixels, @3x):

| Place | Oracle y, height | Linux y, height |
| --- | --- | --- |
| picker | 457, 229 | 457, 231 |
| balances | 734, 536 | 736, 540 |
| plan | 1318, 266 (empty) | 1324, 676 (sample) |

The large title's baseline sits 0.06 pt from the oracle's. Each island is 0.7 to 1.3 pt taller,
because Inter's line height is not SF Pro's, and that adds up down the screen.

Not yet:

- Taps and semantics were on this list. They now come from the engine's accessibility tree (see
  below).
- **Images.** They are left out of the pixels and marked `drawn: false` in `inspect`. Paths,
  strokes, gradients and clips are painted (see the samples, below).

## The score

`oracle/compare/compare.mjs <oracle.jsonl> <linux.jsonl>` matches each Linux frame to the
oracle's by what it shows (the island, its place, its seed after `keys`) and compares sizes, place
offsets and text nodes. `motu/linux/record.sh <dir> <oracle.jsonl>` records the Linux lagoon and
scores it. CI's `engine` job does the same after the oracle, writes the score in the run's summary,
and builds its recorded lagoon as a file.

First score (22 frames matched):

    text agreement 90.7% · mean |Δ| bounds 15.1 px, text y 6.2 px, height 2.5 px, place y 2.5 px · role mismatches 25

Most of that gap was structure, not layout. iOS reads a button as one node: its accessibility label
("Mark Dev paying Ana as done") and the button's bounds, with a role. Linux read the label's text
("Mark paid"), with the text's bounds and no role.

## Accessibility off UIKit

The fork now builds the accessibility tree with no platform bridge (`HeadlessAccessibility.swift`,
fork commit `a2c7b438`). `_HeadlessRenderer.enableAccessibility()` adds a view-graph feature. It
requests `AccessibilityNodesKey` from every view and treats the root as a container, so elements
carry their frames. It also labels `Text` with its own content. The button style's resolved body
combines its label, and adds the button trait and its action. `accessibilityNodes()` returns the
tree as data, and `performAccessibilityAction(on:)` is VoiceOver's double tap.

The Linux renderer's semantics are now that tree, read as the iOS renderer reads UIKit's: role,
clickable, selected, disabled, and bounds relative to the slot. `input tap` performs the node's
action, so a flow's click is answered on Linux and emits the island's event.

Score with it (24 frames matched):

    text agreement 100% · mean |Δ| bounds 5.8 px, text y 1 px, height 2.6 px, place y 2.3 px · role mismatches 0

The 7 frames only in the oracle are `motu check`'s own session in the oracle job, which the Linux
job does not run.

## The lab build

`MOTU_IOS_LAB_FONT=<ttf>` makes `ios/run-renderer.sh` insert `swift/ios-lab-font` into the lagoon
host, and only there; the app is untouched. The library interposes CoreText's font constructors and
draws every system UI font (`.SF…`) in the lab font at the same size. The weight goes on `wght` with
the Linux engine's table, and `opsz` is set to 14, as the Linux engine leaves it. On iOS 18.5,
SwiftUI's fonts come through `CTFontCreateWithFontDescriptor`.

CI's oracle job records a second pass this way (`ios-lab-recording.jsonl`). The engine is scored
against it, and against SF Pro beside it; the published `ios-hello` lagoon stays SF Pro. With the same
font on both sides (CI run 49788834950):

    24 frames · text agreement 100% · mean |Δ| bounds 0 px, text y 0 px, height 0 px, place y 0 px · role mismatches 0 · pixels differing 0.7%

Every size, place and text node of `ios-hello` lands on the oracle's device pixel. The remaining
0.7% of pixels are glyph edges: CoreText and FreeType anti-alias differently. The 2 to 7% width gap
and the 6 px drift measured earlier were the font, not the engine.

`compare.mjs --diffs <dir>` (and `record.sh`, and CI's `ios-engine` artifact) writes the oracle, the
Linux frame and their difference side by side for every frame.

## Test apps: OpenSwiftUI-Samples

`examples/ios-samples` is a motu project over
[OpenSwiftUI-Samples](https://github.com/OpenSwiftUIProject/OpenSwiftUI-Samples) (MIT).
`upstream.sh` fetches it at a pinned commit (`53e73be`) into `upstream/`, which is not committed;
nothing of the samples is copied. Its islands are the samples' stateless views, unchanged:

| Island | View | States |
| --- | --- | --- |
| `x-hello-world` | `HelloWorld.ContentView` | the greeting |
| `x-tile` | `Game2048.TileView(value:)` | 2, 128, 2048, 4096 (the app's "Tiles" preview) |
| `x-board` | `Game2048.BoardView(board:insertionEdge:)` | the app's "Board" preview, empty |
| `x-curve-plot` | `TimingCurves.CurvePlot(preset:time:position:)` | linear halfway, ease out at the end, ease in-out at the start |

- **iOS:** `Package.swift` builds each sample's `Sources/` as a module with Apple's SwiftUI.
- **Linux:** `motu/linux` builds the same sources as upstream builds them against OpenSwiftUI: with
  `-D OpenSwiftUI`, importing OpenSwiftUI and OpenObservation.
- **Seeds:** `Board`, `Edge` and `TimingPreset` aren't `Decodable` in the samples. The lagoon hosts
  say how a seed becomes one (`motu/ios/Lagoon/Seeds.swift`, shared with Linux), through the types'
  own API: `Board(rows:)`, the edge's name, the preset's raw value.
- **CI:** the oracle and engine jobs run for both examples (a matrix). The samples publish as
  `ios-samples` and `ios-samples-linux`.

To build unchanged on Linux, the fork needed two things that SwiftUI gives an app on Apple platforms
(fork commit `861d8c44`): the CoreGraphics types with the import, and `#Preview` (type-checked,
nothing registered). Laying them out found a host bug: the headless host's first pass ran at an
infinite height, and a `GeometryReader` keeping an aspect ratio laid out at NaN. All 10 states now
render on Linux. What they show the engine does not do yet:

- **Paths and gradients were not painted.** These are the board's grid, the curve and its area,
  and the tiles' gradients. Now they are painted, in two parts:
  - **The fork (`102c7e1b`).** Reading a stroke's outline on Linux crashed. OpenRenderBox records a
    stroke and needs CoreGraphics to turn it into an outline, so the fork computes the outline in
    Swift instead (`PathStroker`): segments, joins, caps and dashes become polygons, all wound the
    same way. The snapshot now carries:
    - a path fill's geometry, as SVG path data;
    - its even-odd rule;
    - a gradient's kind, stops and geometry;
    - the clips around an item.

    All of these are in root coordinates. A clip around a single fill needs nothing extra: the
    display list already folds it into the fill's shape, so a tile is a rounded rect filled with
    its gradient.
  - **`MotuRaster`.** It now fills any path with anti-aliasing: the exact coverage across a row,
    16 sub-rows down it, nonzero or even-odd. It shades with linear, radial and angular gradients,
    and draws through clip masks.
- **The board's tiles did not appear.** They are inserted with a transition and an animation,
  and the headless renderer had no clock: a frame was taken at the animation's start, where the
  oracle waits for its end. Fixed in the fork (`5b52348a`): a render runs what it set in motion
  to its end. While the graph asks for another frame, the host's clock moves on and the view
  renders again, as a display link would, without waiting. `repeatForever` stops at 10 s.
- **SF Symbols.** `Image(systemName: "globe")` draws nothing on Linux.
- **A tile has no size of its own.** `TileView` is a gradient with an overlay, and a native
  island's scenario cannot give a frame. So at the lagoon's width and fitting height it is 10 pt
  tall, the gradient's default ideal height; the app's preview frames it at 76 × 76. The oracle
  draws the same strip (Δh 0).

First score against the samples' oracle (CI run 49820429926, 11 frames):

| | Result |
|---|---|
| Pixels differing | 2.8% |
| Text agreement | 56% |
| Mean bounds error | 63.9 px |
| Role mismatches | 0 |

By view:

- **The curve:** 5.4% of pixels differ, and its text and heights agree.
- **The board:** iOS reads it as one "2048 board" element and Linux reads its eleven tiles. That
  is `children: .ignore`, and it accounts for most of the text and bounds error.
- **HelloWorld:** 78 px shorter on Linux, without its "Globe": the missing SF Symbol.

## The whole apps, and SF Symbols

The samples' apps are islands too (`MotuIsland(app:)`): `HelloWorld.HelloWorld`, `Game2048.Game` and
`TimingCurves.TimingCurves`, each its `WindowGroup`'s content, read from the group itself (SwiftUI
keeps it as a closure). The game's first tiles are random; the lab answers libswiftCore's requests
for random bytes from one seeded stream (`MotuLab`, reset before each mount), on Linux and on the
oracle, so both draw the same board.

**SF Symbols** are Apple's and not open, so neither side can ship them. The comparison follows the
user's choice: the symbol's BOX is measured, its drawing is a stand-in, and only the box is a
tolerance zone.

- **Measured.** `examples/ios-samples/LabProbes` is a lab probe, not a sample. It draws each symbol
  the samples use, at the font and scale they use it at, over colour fills, on a baseline marker,
  as a Label's icon and over a text. `symbols/measure.mjs` reads the oracle's frames into
  `symbols/metrics.json`: the layout box, the glyph's rect in it, the baseline, the cap height
  (from what centres it on a Label's title) and the label iOS reads.
- **Drawn.** `symbols/build.mjs` pairs each symbol with a stand-in from an open icon set (`symbols/icons/NOTICE`),
  drawn in the box and ink iOS measured for it (`uikit-metrics.json`), into `symbols/symbols.json`. The Linux renderer
  passes it to the engine as `OPENSWIFTUI_SYMBOLS`. The fork lays the symbol out at those metrics
  and draws the stand-in in the glyph's rect, marked `symbol` in the snapshot.
- **Compared.** `compare.mjs` leaves the Linux frame's symbol rects (grown by a device pixel) out
  of the pixel score. Everything around them is compared as before, and so is each symbol's
  accessibility element (its label and bounds).

The probe found three engine gaps, now fixed in the fork:

- Off CoreText, a text had no cap height, so a Label set its icon 3 pt too low.
- A Label is one element framed by its icon and title, and Linux framed only the title.
- A symbol in a font with a modifier crashed.

## Closing the gap: what the oracle measured

Each fix below came from a frame that differed and, where one case could not say the rule, a lab
probe (`examples/ios-samples/LabProbes`, not a sample) recorded on the oracle:

- **Settling.** A settled look includes every layer's presentation frame, opacity and transform:
  SwiftUI moves a transition's layers itself, with no CoreAnimation keys, and the oracle had taken
  the board mid-insertion.
- **Glyphs on the device-pixel grid.** CoreText puts a glyph's x on the device pixel below and its
  baseline on the nearest one; FreeType now does the same (`MotuRaster/Text.swift`).
- **Font weights** (`WeightProbe`): the lab font's weight axis as iOS sets it. A segmented
  control's selected title is medium, not semibold.
- **Segmented controls** (`SegmentProbe`, 28 controls): every segment gets the share of the width
  less the gaps, rounded down to the half point; starts and ends fall on the point below; the last
  segment takes the leftover, a point at most.
- **Curves** are cut into chords by how far they bend (second differences), within 0.02 point:
  counted from the control polygon's length, a long gentle curve sagged a quarter pixel.
- **Continuous corners** (`CornerProbe`): RoundedRectangle's default corner, traced on the oracle
  and fitted with three cubics (0.11 device pixel at most for radii 10 to 40 points), clamped to
  half the shorter side, with its own fit when a transition has only a radius of edge to run on.
  It is an add-on to OpenRenderBox kept in the fork
  (`Shape/RenderBoxAddOns/ORBPathStorage+ContinuousCorners.swift`). A corner squeezed along both
  edges at once is interpolated and measured once: off by up to 8 points where it leaves the edge.

## Pixel-perfect within tolerance

`compare.mjs` calls a frame pixel-perfect when, outside the symbol zone and the TEXT BAND, at most
0.05% of its pixels differ by more than 32/255. The text band is the box of every text the Linux
frame draws, grown by 2 device pixels: CoreText and FreeType set one glyph at one place and still
antialias it differently. What is left outside it is antialiasing too: a nearly level edge a tenth
of a pixel off tips a run of pixels past the threshold.

Against oracle run 49957679281 (lab build, both sides in Inter):

| | ios-samples | ios-hello |
|---|---|---|
| Frames | 18 | 24 |
| Text agreement | 100% | 100% |
| Mean bounds error | 0.1 px | 0 px |
| Pixels differing (outside symbols) | 0.1% | 0% |
| Outside the text band | 0.01%, worst 0.086% | 0% |
| Pixel-perfect within tolerance | 17/18 | 24/24 |

Every frame of the three sample apps (HelloWorld, Game2048, TimingCurves) passes; the one that does
not is a lab probe's doubly squeezed corner.

## SwiftUI's own display list, per frame

The oracle runs the app with `SWIFTUI_PRINT_TREE=1` (the workflow's `MOTU_IOS_PRINT_TREE`): SwiftUI
prints its display list as it updates it, on standard output. The iOS renderer
(`swift/Sources/MotuRenderer/PrintTree.swift`) passes its output through a pipe, on to the console as
before, and keeps what was printed while a frame settled: every settled answer of the recording has
it as `printTree` (motu's own log lines left out). On the pinned image (run 49976586837) every
mount and key carries one — `(display-list (item #:identity … (frame …) (shape (path …) (paint …)
(style …))))`; a frame SwiftUI did not redraw carries an empty one; an animation prints a tree per
update (at most 1 MiB kept).

The Linux renderer keeps OpenSwiftUI's the same way (`swift/linux-renderer/Sources/MotuRenderer/PrintTree.swift`,
switched on by the same `MOTU_IOS_PRINT_TREE`): the fork's headless renderer prints, under
`OPENSWIFTUI_PRINT_TREE=1`, the display list its snapshot settled on, in SwiftUI's form.
`oracle/compare/tree-compare.mjs` sets the two side by side, frame by frame (paired as
`compare.mjs` pairs them): counters, addresses and module names left out, numbers within 0.001, each frame
is `same`, `geometry` (the same nodes, other numbers: the largest difference and its line) or `structure`
(the first line where they part, and the kinds of node one side has more of). Flags — `#:required`,
`#:platform-group` — are counted apart. `record.sh` writes `tree-compare.txt`/`.json` beside
`compare.json`; it is a diagnosis, never a verdict.

What the comparison showed (oracle run 49976586837), set against the oracle's LAB build (Inter on both
sides: set against SF Pro, text widths differ by font, not by layout), and what was done:

- **Text tracking** was ignored on Linux (Game2048's "SCORE", `.tracking(0.8)`: 4 pt narrower). Fixed
  in the fork: tracking follows every cluster, the last included.
- **A rounded rectangle appended to a path** (BoardView's cells) was the corner a rounded rectangle
  drawn alone has. Fixed: it stays OpenRenderBox's element, printed as SwiftUI prints it (the
  classic continuous corner, 1.52866 radii); drawn alone, a rounded rectangle keeps the measured one.
- **A ScrollView** had a clip where SwiftUI has a platform group (its UIScrollView: `#:platform-group`,
  its item `#:required`). Fixed: OpenSwiftUI's scroll view puts its content in a platform group that
  clips to its bounds. ios-hello's lists: 1 → 8 of 19 the same as SwiftUI's.
- **A stroke's segment** was wound the other way. Fixed: outlined as CoreGraphics outlines it, point
  for point (CurvePlot's grid).
- Not changed, with why:
  - **Text drawing bounds.** SwiftUI's frame for heavy and black text reaches past the text's size
    (about 0.23 of the requested point size left, 0.17 right, 0.19 above, 0.29 below; the requested
    size, before a `minimumScaleFactor` shrinks it). Layout and pixels agree; what decides the outset
    needs a probe of its own (sizes × weights), not a fit to 30 samples.
  - **ultraLight** is 2–3 pt narrower on iOS: there the lab font's `opsz` follows the point size at
    Inter's weight minimum, where the lab build pins it to 14 — a property of the lab build's font
    shim (`swift/ios-lab-font`), not of SwiftUI. The other eight weights agree to a third of a point.
  - **A zero-length stroke** is an item with an empty path in SwiftUI's list and none in OpenSwiftUI's:
    SwiftUI keeps the stroke as a record of its path; off CoreGraphics OpenRenderBox cannot expand
    such a record, so the fork strokes at once and the empty outline is dropped.
  - **A round-capped curve's outline** is curves in SwiftUI's, a polygon in OpenSwiftUI's stroker.
  - **Chrome SwiftUI does not draw**: a segmented Picker or a Slider is a `platform-view` (UIKit) in
    the oracle's list, OpenSwiftUI draws them; a screen's navigation title is UIKit's.
  - **Symbols**: SF Symbols are `shape`s in the oracle's list, the open stand-ins `image`s on Linux.
  - Sub-third-of-a-point widths (a `minimumScaleFactor`'s scale, CoreText's advances) — within the
    layout stage's tolerance.

## Skia draws the Linux frames

The Linux renderer draws a settled frame through `Surface` (`MotuRaster/Surface.swift`): MotuRaster's
own canvas, or a Skia surface (`MotuSkia`, over `CMotuSkia`, a small C face on Skia's C++ API; a pinned
prebuilt static Skia fetched and checked by `fetch-skia.sh`, nothing of it committed). With `MOTU_SKIA`
set at build time the frames go on a Skia surface; `MOTU_RENDER_BACKEND=raster` keeps MotuRaster's.
The surface is Skia's CPU raster one, and stays so: measured on ios-hello's 101 frames (2.8 million
pixels each on average; each settled reply carries `timing`: engine, draw, encode in ms), Skia alone
(`native`) draws a frame in 4.6 ms on the CPU; the engine takes 70–80 ms, PNG encoding about 260 ms,
and the default `draw` mode about 990 ms — MotuRaster computing its exact coverage masks, not Skia
drawing. A GPU would save at most those 4.6 ms, needs a GPU (CI runners have none: software GL is
slower than Skia's CPU raster) and gives pixels per driver. For interactive use the work is the masks
(only where Skia's own antialiasing loses to the oracle: CurvePlot's hairlines) and the frame's
encoding (a faster PNG, or none on the live path), then redrawing only what changed. A GPU surface
stays one more `Surface` constructor, for a native window with heavy effects.

A Skia surface works in one of three ways (`MOTU_SKIA_MODE`):

- **`draw`** (the default): Skia draws: fills, gradient shaders, blending, glyph runs from the shared
  shaping (no contrast or gamma on glyph masks), drop-shadow image filters. The EDGES are MotuRaster's,
  measured against the oracle: curves flattened by bend, coverage exact across a row and over 16
  sub-rows down it (rounded rects and ellipses by the distance to their edge), handed to Skia as alpha
  masks, as Skia's GPU backend draws the paths it rasterizes in software.
- **`native`**: Skia's own antialiasing too, on MotuRaster's flattened polygons. Exact-area edges
  score worse on hairlines: TimingCurves' grid and stroke, ios-samples 16/18 against 17/18.
- **`exact`**: MotuRaster draws and Skia takes each draw's pixels onto its surface: MotuRaster's
  frame to the bit (24/24 and 101/101 pictures), Skia computing no pixel.

Skia's own drawing cannot be MotuRaster's to the bit: it blends in float with 8-bit coverage, evaluates
gradients, blurs and glyph coverage itself, and picks SIMD code per CPU (on a GPU, per driver). So it is
judged against the oracle, which is the reference MotuRaster itself is only within tolerance of.

**No regression, judged against the oracle:** the engine job records every state twice on one build,
on a Skia surface and on MotuRaster's canvas, and `same-results.mjs` fails it if Skia does worse on any
frame at any stage (text, roles, layout, pixels within the tolerance) or in any summary count; where
the pictures differ is reported, not judged (`--exact` asks for the same comparison and the same
bytes). Locally against the pinned run: `draw` 17/18 and 22/24 like MotuRaster, no verdict worse,
numbers moved in 5 and 11 frames (a pixel share's fourth decimal). `MotuSkiaTests`: `exact` to the bit,
`draw` within 3/255 of MotuRaster with no pixel more than 32/255 apart.

## Live: the app at 60 frames a second

A page turns live on (NRP `stream`, the protocol the Android renderer speaks; `Live.swift`) and the
renderer pushes the frames as they happen: the engine's next frame (`_HeadlessRenderer.renderFrame(after:)`
moves its clock by the time that passed and renders once, nothing settled; `nextFrameIn` says when it
wants another), drawn by Skia alone (`native`), sent as PNGs of what changed, `MOTF` binary messages the
page acknowledges. While a page streams, the main queue is drained between requests, so what the app
posts there runs as on a device (a `.task`, a `Task.sleep`'s next step); settled frames still run none of
it. A press and release in one place is a tap on the node under the finger; drags and the wheel are not
wired yet. What the tap writes reaches the other islands as `keys` marked `live`: the view takes it
without a settled frame (that would end what is animating), and the next frames show it — on ios-hello's
balances screen, 36 ms from the finger lifting to the new pixels on the page. Once nothing has moved for 200 ms the renderer says `still` and the page reads its islands
again, without pictures.

What it took, measured with `bench/live-bench.mjs` (a page's side of the stream: it taps, acknowledges,
counts) on an i7-9750H, a release build:

| | frames a second | per frame |
|---|---|---|
| first stream (whole frame, `native`) | 1.3 | 780 ms: 712 drawing |
| shadow layers the caster's size, not the screen's | 23 | engine 12, draw 18, encode 3 |
| text set once, not every frame (fork: the glyph cache) | 29 | engine 3.8 (the engine itself: 0.2) |
| only what changed redrawn, in bands at once, off the main thread | **62** (Game2048's New Game) | engine 2, paint 6 (in parallel) |

- **Shadows** were blurred over a layer the whole screen's size; bounded by what casts them, the pixels
  are the same (settled frames too) and a shadow costs a millisecond.
- **The snapshot set every text again** each frame (`NonDarwinTextLayout`): the same text in the same box
  is now taken from a cache, its attributes compared whole.
- **What changed**: the display list compared with the frame before, item by item in drawing order;
  what a changed item reaches (its path, text's overhang, its shadow's blur), before and after, is drawn
  again, over the picture kept from the frame before.
- **Bands**: the screen in bands of 256 rows, each drawing its rows of the one picture on its own core,
  each with its own fonts, and encoding its own PNG (zlib level 1, Sub filter); the engine makes the next
  frame meanwhile. A band draws on the picture's own pixels, clipped to its rows, so a blur reads what is
  cast beyond them.

**The drift accepted:** Skia antialiases a path's edge a little differently on the rows next to a clip's
edge, so the picture drawn in bands differs from the picture drawn whole on a few rows by each seam,
where an edge crosses it (`MotuSkiaTests`: under 0.2% of the bytes, within 8 rows of a cut). The
damage is redrawn down whole bands, so those seams are the only clip edges across and a frame redrawn
is, to the bit, that frame drawn in bands: nothing shimmers. With `native` itself (not `draw`: the
edges measured against the oracle cost 990 ms a frame) that is what live gives up, and only live:
settled frames, the evidence, are drawn as before.

TimingCurves' Play runs at about 50 frames a second: its own loop sleeps 16 ms between steps, which on
Linux comes to 20; the renderer has room to spare (engine 4, paint 10). A GPU is not needed: the CPU
does a frame in a third of the display's interval.

## Next, in order

1. **The corpus of GOAL.md**: API cases weighted by real usage, scored by stage (structure, layout,
   pixels), with the oracle and the implementation as separate roles.
2. **The debug tree.** `_ViewDebug.makeDebugData` needs the attribute graph's tree API
   (`Subgraph.treeRoot()` is a stub): the plan's "complete OpenAttributeGraph" item.
3. **Corners squeezed along both edges**, measured across ratios, should a case need them.
