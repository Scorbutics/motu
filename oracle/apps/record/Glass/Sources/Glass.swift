import SwiftUI

// What a material makes of what is under it, asked of iOS: every material in both colour schemes over one flat colour a
// page (its tint and saturation), over an edge (how far it blurs), with each level of text on it; and `blur` by itself.

@main
struct GlassApp: App {
    var body: some Scene {
        WindowGroup { Pages() }
    }
}

private struct Pages: View {
    @State private var page = 0

    private let colors: [Color] = [
        Color(red: 1, green: 1, blue: 1), Color(red: 0, green: 0, blue: 0), Color(red: 0.5, green: 0.5, blue: 0.5),
        Color(red: 1, green: 0, blue: 0), Color(red: 0, green: 0, blue: 1), Color(red: 1, green: 0.6, blue: 0.2),
    ]

    var body: some View {
        VStack(spacing: 8) {
            Button("next") { page += 1 }
                .frame(width: 100, height: 30)
                .background(Color.white)
            if page <= colors.count { Materials() } else { Blurs() }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background {
            if page < colors.count {
                colors[page].ignoresSafeArea()
            } else if page == colors.count {
                VStack(spacing: 0) {
                    ForEach(0..<9) { row in
                        (row % 2 == 0 ? Color.white : Color.black)
                    }
                }
                .ignoresSafeArea()
            } else {
                Color.white.ignoresSafeArea()
            }
        }
    }
}

private struct Materials: View {
    var body: some View {
        HStack(spacing: 10) {
            column.environment(\.colorScheme, .light)
            column.environment(\.colorScheme, .dark)
        }
    }

    private var column: some View {
        VStack(spacing: 10) {
            card(.ultraThinMaterial)
            card(.thinMaterial)
            card(.regularMaterial)
            card(.thickMaterial)
            card(.ultraThickMaterial)
            card(.bar)
        }
    }

    private func card(_ material: Material) -> some View {
        HStack(spacing: 6) {
            Rectangle().fill(.primary).frame(width: 24, height: 40)
            Rectangle().fill(.secondary).frame(width: 24, height: 40)
            Rectangle().fill(.tertiary).frame(width: 24, height: 40)
            Rectangle().fill(.quaternary).frame(width: 24, height: 40)
            Text("Hi").foregroundStyle(.secondary)
        }
        .frame(width: 180, height: 90)
        .background(material, in: RoundedRectangle(cornerRadius: 12))
    }
}

private struct Blurs: View {
    var body: some View {
        VStack(spacing: 30) {
            Circle().fill(Color.blue).frame(width: 160, height: 160).blur(radius: 30)
            Rectangle().fill(Color.black).frame(width: 160, height: 80).blur(radius: 10)
            Text("Blurred words").font(.title).blur(radius: 3)
            Rectangle().fill(Color.red).frame(width: 160, height: 80).blur(radius: 10).opacity(0.5)
            Rectangle().fill(Color.black).frame(width: 160, height: 80).blur(radius: 10, opaque: true)
        }
        .padding(.top, 30)
    }
}
