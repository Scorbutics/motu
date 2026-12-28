// What iOS does with a finger held inside a scroll view, and with a stored value that an object keeps.
import SwiftUI

@main
struct HoldsApp: App {
    var body: some Scene { WindowGroup { Holds() } }
}

final class Settings: ObservableObject {
    @AppStorage("holds.count") var count = 0
}

/// Shows the object only: it does not read the stored value itself.
struct Kept: View {
    @ObservedObject var settings: Settings
    let name: String

    var body: some View { Text("\(name) \(settings.count)") }
}

struct Holds: View {
    @StateObject private var one = Settings()
    @StateObject private var other = Settings()
    @State private var held = 0
    @State private var changes = 0
    @State private var ended = "never"
    @State private var moved = CGSize.zero

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Kept(settings: one, name: "One")
                Kept(settings: other, name: "Other")
                Button("Add") { one.count += 1 }
            }
            .frame(height: 50)
            Text("Held \(held), changes \(changes > 0 ? "some" : "none"), ended \(ended)").frame(height: 30)
            ScrollView {
                VStack(spacing: 0) {
                    Text("Hold me")
                        .frame(maxWidth: .infinity).frame(height: 150).background(.yellow)
                        .onLongPressGesture { held += 1 }
                    Text("Carry me")
                        .frame(maxWidth: .infinity).frame(height: 150).background(.mint)
                        .offset(moved)
                        .gesture(
                            LongPressGesture().sequenced(before: DragGesture())
                                .onChanged { value in
                                    changes += 1
                                    if case let .second(true, drag?) = value { moved = drag.translation }
                                }
                                .onEnded { value in
                                    if case let .second(true, drag?) = value { ended = drag.translation.height > 0 ? "down" : "up" } else { ended = "short" }
                                }
                        )
                    ForEach(1 ..< 21) { Text("Line \($0)").frame(maxWidth: .infinity).frame(height: 60) }
                }
            }
        }
        .onAppear { UserDefaults.standard.removeObject(forKey: "holds.count") }
    }
}
