// The lab's controls probe: not a sample. Controls in the states and styles apps use most (counted in
// open-source apps, oracle/coverage/weights.json): a disabled button, the plain and borderless button
// styles. The oracle's accessibility tree frames each. (Not Toggle or ProgressView yet: the engine
// stops in their LabeledContent style; handoff/engine-gaps.md.)
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct ControlsProbe: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button("Disabled") {}
                .disabled(true)
            Button("Plain") {}
                .buttonStyle(PlainButtonStyle())
            Button("Borderless") {}
                .buttonStyle(BorderlessButtonStyle())
        }
        .padding(16)
    }
}
