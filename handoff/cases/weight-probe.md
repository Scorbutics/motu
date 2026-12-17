# LabProbes.WeightProbe: fails stage 3 (layout), run 50035073900

The view (examples/ios-samples/LabProbes/Sources/WeightProbe.swift): one line `Hamburgefonstiv 0123`
per `Font.Weight` (ultraLight … black) at `.system(size: 16)` and `size: 17`, each `.fixedSize()`,
over a fill. Lab font on both sides: InterVariable.ttf (axes wght 100–900, opsz).

Text node bounds, px at density 3 (x, y, width, height); Δ = engine − oracle:

| size | weight     | oracle width | Δ width |
|------|------------|--------------|---------|
| 16   | ultraLight | 481          | +6      |
| 16   | thin       | 496          | −1      |
| 16   | light…black| 504…553      | 0       |
| 17   | ultraLight | 508          | +9      |
| 17   | thin…black | 526…588      | 0       |

Every weight from light up matches to the pixel; ultraLight is 2 pt (16) and 3 pt (17) too wide.
The engine already sets ultraLight at wght 100, the axis minimum (PlatformFontFace.cssWeight), so the
oracle's ultraLight line is narrower than wght 100 alone gives.

Fitting the oracle widths with harfbuzz on the same font (the wght that gives each width):

| weight     | opsz at its default: 16 pt, 17 pt | opsz = point size: 16 pt, 17 pt |
|------------|-----------------------------------|---------------------------------|
| ultraLight | none (narrower than wght 100)     | 105, 103                        |
| thin       | 211, 201                          | 268, 282                        |
| light      | 303, 308                          | 353, 382                        |
| regular    | 407, 406                          | 462, 486                        |
| bold       | 709, 704                          | 740, 751                        |
| black      | 900, 900                          | 900, 900                        |

From thin up, one wght per weight fits both sizes at the default optical size (what cssWeight does).
ultraLight is consistent only as wght ≈ 100 with the optical-size axis at the point size: widths
480.6 and 507.8 px against the oracle's 481 and 508. Candidate fix: a weight below the wght axis's
minimum is set at the minimum with opsz = point size; the face is then per size, and text must be
measured and drawn with the same variations. Two sizes of one font only: a probe at more sizes
(and a second variable font) would confirm it before relying on it.
Stage 3 bound: 0.5 pt = 1.5 px.
