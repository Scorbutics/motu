// Where a picker's menu opens, asked of iOS: pickers, short and long, at several places across the screen and down it,
// and plain menus beside them (turangarusso/Ebay-Redesign's opened 12 points from where ours did).
import SwiftUI

@main
struct PickersApp: App {
    var body: some Scene { WindowGroup { Pickers() } }
}

struct Place: Identifiable {
    var id: String
    /// From the leading edge, or from the trailing one.
    var leading: CGFloat?
    var trailing: CGFloat?
    var isMenu = false
}

struct Pickers: View {
    let upper = [
        Place(id: "L4", leading: 4), Place(id: "L20", leading: 20), Place(id: "L41", leading: 41),
        Place(id: "Long at L41", leading: 41), Place(id: "L80", leading: 80), Place(id: "L120", leading: 120),
        Place(id: "Middle"), Place(id: "R80", trailing: 80), Place(id: "R41", trailing: 41),
        Place(id: "Long at R41", trailing: 41), Place(id: "End", trailing: 4),
        Place(id: "Menu L41", leading: 41, isMenu: true), Place(id: "Menu R41", trailing: 41, isMenu: true),
    ]
    let lower = [Place(id: "Low L41", leading: 41), Place(id: "Low R41", trailing: 41)]

    var body: some View {
        VStack(spacing: 4) {
            ForEach(upper) { Placed(place: $0) }
            Spacer()
            ForEach(lower) { Placed(place: $0) }
        }
    }
}

struct Placed: View {
    var place: Place
    @State private var chosen = 0

    var body: some View {
        HStack(spacing: 0) {
            if let x = place.leading { Color.clear.frame(width: x, height: 1) } else { Spacer(minLength: 0) }
            if place.isMenu {
                Menu(place.id) { ForEach(1 ..< 5) { n in Button("Choice \(n)") {} } }
            } else {
                Picker("Which", selection: $chosen) {
                    Text(place.id).tag(0)
                    ForEach(1 ..< 5) { Text("Choice \($0)").tag($0) }
                }
                .pickerStyle(.menu)
            }
            if let x = place.trailing { Color.clear.frame(width: x, height: 1) } else { Spacer(minLength: 0) }
        }
    }
}
