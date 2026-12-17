// The lab's observable-objects probe: not a sample. A model object handed down the ways apps hand
// one (counted in open-source apps, oracle/coverage/weights.json): owned by a view (@StateObject),
// passed to a child (@ObservedObject), put in the environment (.environmentObject, @EnvironmentObject),
// and a value set in the environment by key path. Each reads it into text the oracle frames.
#if OpenSwiftUI
import OpenCombine
import OpenSwiftUI
#else
import Combine
import SwiftUI
#endif

final class ProbeModel: ObservableObject {
    @Published var title = "Model title"
    @Published var count = 3
}

struct ObjectsProbe: View {
    @StateObject private var model = ProbeModel()

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(model.title)
                .font(.headline)
            ObservedRow(model: model)
            EnvironmentRow()
                .environmentObject(model)
            Text("Not editable here")
                .environment(\.isEnabled, false)
            Button("Add one") {
                withTransaction(Transaction(animation: .easeInOut(duration: 0.2))) {
                    model.count += 1
                }
            }
        }
        .padding(16)
    }
}

private struct ObservedRow: View {
    @ObservedObject var model: ProbeModel

    var body: some View {
        Text("Observed count: \(model.count)")
    }
}

private struct EnvironmentRow: View {
    @EnvironmentObject var model: ProbeModel

    var body: some View {
        Text("From the environment: \(model.count)")
    }
}
