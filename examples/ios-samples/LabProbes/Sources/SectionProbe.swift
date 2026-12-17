// The lab's sections probe: not a sample. Grouping and button calls apps make often (counted in
// open-source apps, oracle/coverage/weights.json): sections with and without a header outside a list,
// buttons in the plain and default styles, a tap counted twice, a long press, a spring animation, a
// transaction built empty. The oracle's accessibility tree frames each label.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct SectionProbe: View {
    @State private var taps = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Section("Header text") {
                Text("Under a titled section")
            }
            Section {
                Text("Under an untitled section")
            }
            Section {
                Text("Section content")
            } header: {
                Text("Header view")
                    .font(.footnote)
            }
            Button("Plain style") {}
                .buttonStyle(.plain)
            Button("Default style") {}
                .buttonStyle(DefaultButtonStyle())
            Text("Taps: \(taps)")
                .gesture(TapGesture(count: 2).onEnded { taps += 1 })
                .simultaneousGesture(LongPressGesture(minimumDuration: 0.5, maximumDistance: 10).onEnded { _ in
                    var transaction = Transaction()
                    transaction.animation = .spring(response: 0.3, dampingFraction: 0.8, blendDuration: 0)
                    withTransaction(transaction) { taps = 0 }
                })
        }
        .padding(16)
    }
}
