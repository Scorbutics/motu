# Toggle draws the phone's switch: API cases, capture 50201208132

`Toggle("Lab", isOn: .constant(true))` in `HStack(spacing: 4) { <toggle>; Text("End") }` under a
`Text("Start")`. Off Darwin it stopped the engine (`Never may not have Body == Never`):
SwitchToggleStyle had no switch to put in its LabeledContent.

Oracle display list (points): the label `Lab` at (8, 38); the switch, a platform view, at
(310, 33) 49 × 31; `End` at (363, 38): 4 points after the switch's 49-point frame.
Oracle pixels (density 3) around the switch:

- the track is a 51 × 31 capsule from the switch's leading edge (px 930…1082 on the switch's row):
  2 points past its frame, under the gap before `End`; colour (52, 199, 89) when on;
- the thumb is a white disc 27 points across (px 996…1076), 2 points in from the track's end;
- a soft shadow darkens the track left of and below the thumb, to about (47, 180, 81).

Oracle semantics: one node `Lab, 1`, role button, bounds [24, 99, 1053, 93] px (the label's leading
edge through the switch's frame, the switch's 31-point height).

Still open: `Toggle("Lab", systemImage: "Lab", isOn:)` frames that node from the label's text
(16 pt), where the oracle frames it from the Label's empty icon (a zero-size item at 8 pt): the
engine's accessibility geometry skips shapes with an empty bounding rect.

## The element is the whole control (capture 50234120029)

`Toggle("Lab", systemImage: "Lab", isOn: .constant(true))`: no symbol has that name, so the label's
icon is laid out at zero by zero, at (8, 38), its title at (16, 38). The toggle's one element, `Lab, 1`,
is [24, 99, 1053, 93] px: from x 8 (the control's leading edge, where the empty icon is), not from the
title. `Toggle("Lab", isOn:)` reads the same bounds. A Label alone (`Label("Lab", systemImage: "Lab")`)
is framed by its title only: the empty icon is in the toggle's element because the element is the
control, not because an empty icon counts.
