# ProgressView draws the phone's progress views: API cases, captures 50201208132 and 50221144867

Off Darwin both default styles stopped the engine (no UIProgressView or UIActivityIndicatorView to
host). Cases, each in `HStack(spacing: 4) { <view>; Text("End") }` under a `Text("Start")`:

| case                                | expression                          |
|-------------------------------------|-------------------------------------|
| `ProgressView.init(_:)`             | `ProgressView("Lab")`               |
| `ProgressView.init(_:value:total:)` | `ProgressView("Lab", value: 0.5)`   |

## Linear (`ProgressView("Lab", value: 0.5)`)

Oracle display list (points): the progress view at (8, 33) 351 × 28.67: `Lab` at its top, and the
bar, a platform view, at (0, 24.67) 351 × 4 (the label's height and 4 points under it), as wide as
the view is offered.
Oracle pixels (density 3): the bar's track is a capsule 12 px high, (228, 228, 229): the system
fill (120, 120, 128) at 20% over white. The fill is a capsule of (0, 121–122, 253–255), the accent
blue, from the leading edge to half the width (px 24…551 of 24…1077).
Semantics: one node `Lab, 50%`, bounds [24, 99, 1053, 86] px: the whole view.

## Circular (`ProgressView("Lab")`)

Oracle display list: the view at (168.67, 32.67) 29.67 × 47.33; the indicator, a platform view,
at (5, 0) 20 × 20 (centred over the label); `Lab` at (0, 26.67).
Oracle pixels: eight rounded spokes about the indicator's centre, 2.5 points wide, from 3.5 to 9.83
points out, (60, 60, 67) at opacities. The oracle now holds the indicator at rest (its turn stopped
before the frame is taken, motu 55bc6f9), capture 50221144867, clockwise from the spoke pointing
right: 0.164, 0.251, 0.338, 0.426, 0.508, 0.164, 0.164, 0.164 (the darkest pointing left). Before,
each capture caught a different frame of the turn (50201208132: 0.467, 0.164, 0.164, 0.164, 0.164,
0.21, 0.292, 0.379). The label is (138, 138, 142): the secondary colour.
Semantics: one node `Lab, 1`, bounds [506, 98, 89, 142] px: the whole view. With no fraction, the
value read is 1.
