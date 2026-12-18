# LabeledContent with a title is one element: API cases, capture 50191590878

| case                              | expression                                  |
|-----------------------------------|---------------------------------------------|
| `LabeledContent.init(_:content:)` | `LabeledContent("Lab", content: { Text("Lab") })` |
| `LabeledContent.init(_:value:)`   | `LabeledContent("Lab", value: "Lab")`       |

Each sits in `HStack(spacing: 4) { <expression>; Text("End") }` under a `Text("Start")`.

Oracle semantics, both cases (px at density 3: x, y, width, height):

    Start     bounds [  24, 25,  115, 62]
    Lab, Lab  bounds [  24, 99, 1053, 62]   one node: the label, ", ", the content
    End       bounds [1089, 99,   93, 62]

The engine: two nodes `Lab` and `Lab` where the oracle has one `Lab, Lab` (stage 2 fails).
The node is framed by the whole labeled content (title through value), and reads as a combined
element does.
