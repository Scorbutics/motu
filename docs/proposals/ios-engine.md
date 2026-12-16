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

## Next, in order

1. **Gaps the islands hit.** `ScrollView` is not available on Linux (`YouPicker`).
   `BorderedButtonStyle` has no body (`SettlePlan`: the graph stops). The root screen uses
   `NavigationStack`, `navigationTitle`, `sheet`, `presentationDetents` and `ShareLink`, none of
   which exist yet.
2. **A motu host in the fork.** A headless host like `StdoutRendererHost`, at the device's size and
   scale, that returns the display list as data (items, frames, text, colours) for one mounted view.
   motu's Linux renderer speaks NRP with it, using the registry generator step 1 already has: the
   app's sources compile against a module named `SwiftUI` that re-exports OpenSwiftUI.
3. **The lab build on the oracle.** Inter for the system font in the Simulator too, so the two sides
   compare like with like.
4. **Structure.** The accessibility tree, which the oracle already records, from the fork's
   accessibility nodes.
5. **Pixels.** A Skia (or FreeType and a rasterizer) renderer for the display list.
6. **The debug tree.** `_ViewDebug.makeDebugData` needs the attribute graph's tree API
   (`Subgraph.treeRoot()` is a stub): the plan's "complete OpenAttributeGraph" item.

Test apps beyond `ios-hello`: [OpenSwiftUI-Samples](https://github.com/OpenSwiftUIProject/OpenSwiftUI-Samples).
