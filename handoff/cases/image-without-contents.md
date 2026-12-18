# An image with nothing to draw is still an element: API cases, capture 50191590878

The cases (examples/ios-samples/ApiCases/Sources/Generated): an image the app has no asset or symbol
for, inside `HStack(spacing: 4) { <image>; Text("End") }` under a `Text("Start")`.

| case                                     | expression                                      |
|------------------------------------------|-------------------------------------------------|
| `Image.init(_:bundle:)`                  | `Image("Lab")`                                  |
| `Image.init(_:variableValue:bundle:)`    | `Image("Lab", variableValue: 0.5)`              |
| `Image.init(_:variableValue:bundle:label:)` | `Image("Lab", variableValue: 0.5, label: Text("Lab"))` |
| `Image.init(_internalSystemName:)`       | `Image(_internalSystemName: "Lab")`             |
| `Image.init(_internalSystemName:variableValue:)` | `Image(_internalSystemName: "Lab", variableValue: 0.5)` |
| `Image.init(systemName:variableValue:)`  | `Image(systemName: "Lab", variableValue: 0.5)`  |

Oracle semantics for `Image.init(_:bundle:)` (px at density 3: x, y, width, height):

    Start  bounds [546,  25, 115, 62]  role -
    Lab    bounds [546, 130,   0,  0]  role image
    End    bounds [558,  99,  93, 62]  role -

The image draws nothing and is laid out at zero size, yet it is an element: role image, labelled
with the name it was given (the label it would read had it been found), framed by its zero-size box.
The other cases above record the same `Lab` image node.

The engine: no `Lab` node (stage 2 fails, the text `Lab` missing); `Start` and `End` match.

Public documentation (Image.init(_:bundle:)): "uses the name as the accessibility label".
