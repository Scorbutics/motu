// The same, as apps that say what they import write it: Combine and Observation by name, and Combine's
// Foundation publishers (docs/proposals/ios-apple-stubs.md, step 1).
import Combine
import Foundation
import Observation
import SwiftUI

final class TickingStore: ObservableObject {
    @Published var ticks = 0
    private var cancellables = Set<AnyCancellable>()
    init() {
        Timer.publish(every: 1, on: .main, in: .common).autoconnect()
            .sink { [weak self] _ in self?.ticks += 1 }
            .store(in: &cancellables)
        NotificationCenter.default.publisher(for: Notification.Name("motu.tick"))
            .map { _ in 1 }
            .sink { [weak self] in self?.ticks += $0 }
            .store(in: &cancellables)
    }
}

@Observable final class NamedModel {
    var name = "Lab"
}

struct WithFrameworksView: View {
    @ObservedObject var store: TickingStore
    @Bindable var model: NamedModel
    var body: some View {
        VStack {
            Text("\(model.name) \(store.ticks)")
            TextField("Name", text: $model.name)
        }
    }
}
