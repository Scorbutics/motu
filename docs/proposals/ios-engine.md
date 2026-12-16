# iOS engine on Linux: step 2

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
- **In motu, `swift/linux-renderer`**: the lagoon host API of `swift/` (`MotuIsland`, `MotuRoot`,
  `MotuLagoon(...).run()`), a module named `SwiftUI` that re-exports OpenSwiftUI, NRP v0 on a POSIX
  WebSocket (origins checked as the Android renderer checks them), and MotuRaster: the snapshot
  painted (HarfBuzz and FreeType with the font the engine measured with, PNG through zlib).
- **The host, `examples/ios-hello/motu/linux`**: the same generated registry as `motu/ios`, and the
  app's `SettleKit` linked, not copied. `ios/run-renderer.sh` hands over to it on any machine that is
  not a Mac (or with `MOTU_IOS_ENGINE=openswiftui`).

Recorded lagoon: https://motu.bulgarelli.dev/Scorbutics/motu/latest/ios-hello-linux. All 17 states
replay, next to the oracle's at `…/latest/ios-hello`.

Where the screen's places land, against the oracle (device pixels, @3x):

| Place | Oracle y, height | Linux y, height |
| --- | --- | --- |
| picker | 457, 229 | 457, 231 |
| balances | 734, 536 | 736, 540 |
| plan | 1318, 266 (empty) | 1324, 676 (sample) |

The large title's baseline sits 0.06 pt from the oracle's. Each island is 0.7 to 1.3 pt taller,
because Inter's line height is not SF Pro's, and that adds up down the screen.

Not yet:

- **Taps.** `input` gets error 1. The fork has no accessibility actions, so a flow's click stays
  the oracle's to answer. The `ios-hello` flows drive by keys, so all of them replay.
- **Semantics.** Nodes are the text runs. A button is its label's text, with no role and not
  clickable. The oracle reads an accessibility tree.
- **Images and arbitrary paths.** They are left out of the pixels and marked `drawn: false` in
  `inspect`.

## Next, in order

1. **The lab build on the oracle.** Inter for the system font in the Simulator too, so the two sides
   compare like with like, pixel for pixel.
2. **A Linux job in CI.** Build `motu/linux` and record its lagoon beside the oracle's. Diff the two
   recordings (places, node bounds, pixels): that diff is step 3's score.
3. **Structure and taps.** The accessibility tree and its actions from the fork's accessibility
   nodes. Then semantics match the oracle's, and flows can click.
4. **The debug tree.** `_ViewDebug.makeDebugData` needs the attribute graph's tree API
   (`Subgraph.treeRoot()` is a stub): the plan's "complete OpenAttributeGraph" item.

Test apps beyond `ios-hello`: [OpenSwiftUI-Samples](https://github.com/OpenSwiftUIProject/OpenSwiftUI-Samples).
