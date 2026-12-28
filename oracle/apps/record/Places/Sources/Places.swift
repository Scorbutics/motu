// Where iOS puts a menu for a control that is anywhere in the window: seven across, and down the middle.
import SwiftUI

@main
struct PlacesApp: App {
    var body: some Scene { WindowGroup { Places() } }
}

struct Places: View {
    private let across: [CGFloat] = [40, 90, 130, 170, 230, 270, 310, 362]
    private let down: [CGFloat] = [100, 260, 340, 380, 460, 540, 640, 740]

    var body: some View {
        ZStack(alignment: .topLeading) {
            Color.clear
            ForEach(across.indices, id: \.self) { i in choices("X\(i)").position(x: across[i], y: 300) }
            ForEach(down.indices, id: \.self) { i in choices("Y\(i)").position(x: 201, y: down[i]) }
        }
        .ignoresSafeArea()
    }

    private func choices(_ name: String) -> some View {
        Menu(name) {
            Button("First") {}
            Button("Second") {}
            Button("Third") {}
        }
    }
}
