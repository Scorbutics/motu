# LabProbes.StyleProbe: fails stage 3 (layout), run 50063690242

The view (examples/ios-samples/LabProbes/Sources/StyleProbe.swift), its one failing node:

    Text("A line long enough to wrap across the probe, its lines centred by the alignment it asks for.")
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)

in a `VStack(alignment: .leading)` padded 16 on a 402 pt wide screen (proposed width 370 pt). Body font,
17 pt, InterVariable.ttf on both sides. Nine other text nodes match to the pixel.

| text                    | oracle (x, y, w, h) px | Δ            |
|-------------------------|------------------------|--------------|
| "A line long enough…"   | 48, 511, 1096, 124     | 0, 0, −14, 0 |

Both sides break the same two lines (height matches). Line widths shaped with harfbuzz, same font and
size, px at density 3:

    "A line long enough to wrap across the probe,"      1081.4
    "A line long enough to wrap across the probe, "     1095.7   ← the oracle's width
    "its lines centred by the alignment it asks for."   1056.3
    " "                                                   14.3

The oracle sizes wrapped text by the widest line INCLUDING the whitespace it broke at; the engine
trims it. (CoreText's typographic line width counts trailing whitespace; public docs:
CTLineGetTypographicBounds vs CTLineGetTrailingWhitespaceWidth.)
