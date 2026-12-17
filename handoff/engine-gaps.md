# Engine gaps: APIs the engine stops on

Found while writing API probes (examples/ios-samples/LabProbes). Each stops the Linux host, so its probe
leaves it out until the engine draws it.

## Toggle, ProgressView (2026-12-17)

`Toggle("Notifications", isOn: $on)` and `ProgressView()` in a VStack: the host stops with

    OpenSwiftUICore/DynamicProperty.swift:327: Fatal error: Never may not have Body == Never
    BodyAccessor.makeBody ← View.makeViewList (conformance Never)
    ← ViewAlias._makeViewList (LabeledContentStyleConfiguration.Content), repeated
    ← AccessibilityLabeledContentContentModifier ← StyleModifier._makeViewList

Their default styles resolve through LabeledContent's configuration content, whose alias reaches a
`Never` body. Usage weight (oracle/coverage/weights.json): Toggle 235, ProgressView.init() 267,
ProgressView 165.
