# A resizable SF Symbol stretches its glyph over its frame: API case, capture 50234120029

Case `Image.resizable(capInsets:resizingMode:)`, in `HStack(spacing: 4) { <view>; Text("End") }` under
a `Text("Start")`:

    Image(systemName: "star").resizable()

Oracle view tree (points): the image takes the HStack's free width, (8, 32.67) 351 × 21.33. Its glyph,
the ColorShapeLayer, is that same rect: the glyph is drawn edge to edge, its aspect not kept. The
symbol's unresized box and the margins its glyph has inside it (star: box 22 × 20, glyph at 1.67, 1,
18.67 × 18, from LabProbes.SymbolProbe) play no part.
Semantics: one node `Favorite`, image, bounds [24, 98, 1053, 64] px: the whole frame.

So a symbol that is not resizable is framed by its glyph inside the box layout gives it, and a
resizable one is its frame.
