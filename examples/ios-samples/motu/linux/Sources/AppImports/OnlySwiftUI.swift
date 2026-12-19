// An app's view file as apps write it: `import SwiftUI` alone, and the Combine and Observation names
// SwiftUI's public imports make visible on iOS. It builds on Linux, or the Linux host has a gap
// (docs/proposals/ios-apple-stubs.md, step 1).
import SwiftUI

final class OnlySwiftUIStore: ObservableObject {
    @Published var count = 0
}

@Observable final class OnlySwiftUIModel {
    var count = 0
}

struct OnlySwiftUIView: View {
    @StateObject private var store = OnlySwiftUIStore()
    @State private var model = OnlySwiftUIModel()
    var body: some View {
        Button("\(store.count) · \(model.count)") {
            store.count += 1
            model.count += 1
        }
    }
}

/// The environment's dismiss action, as an edit screen uses it.
struct DismissingView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.isPresented) private var isPresented
    var body: some View {
        Button(isPresented ? "Done" : "Close") { dismiss() }
    }
}

/// UIKit's names through SwiftUI alone, as on iOS (LabProbes/Sources/UIKitThroughSwiftUI.swift), and
/// SwiftUI's bridges from them.
struct UIKitThroughSwiftUIView: View {
    let tint = UIColor(red: 0.2, green: 0.4, blue: 0.6, alpha: 1)
    let font = UIFont.systemFont(ofSize: 17)
    var body: some View {
        Image(uiImage: UIImage(systemName: "star") ?? UIImage())
            .foregroundStyle(Color(uiColor: tint))
    }
}
