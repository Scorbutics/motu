// The lab's SF Symbol probe: not a sample. Each symbol the samples draw, at the font and scale they
// draw it at, placed three ways, each image and text over a colour fill whose frame the oracle's view
// tree reports:
//
//   baseline  a 3×3 marker in a first-text-baseline HStack: the marker's bottom is the image's baseline
//   label     the image as a Label's icon: where the title-and-icon style puts it beside its title
//   stack     the image over a text in a VStack: the spacing a stack leaves under a symbol
//
// The oracle measures the symbols here (their layout box, baseline, and what centres them on a line
// of text); OpenSwiftUI on Linux draws an open-licence stand-in in that box. Both sides render this
// same view, so the probe is itself compared like any island.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct SymbolProbe: View {
    struct Case {
        var name: String
        var font: Font
        var scale: Image.Scale
    }

    /// Where the samples use each (and the controls the engine draws with them: the menu picker's
    /// chevrons, the share link's icon): HelloWorld's globe (body, large); Game2048's restart button
    /// (headline bold), its footer (callout) and its 2048 banner (headline); TimingCurves' play and
    /// pause button (body semibold); the generated API cases' star (body, as an image in a row; bold, in a
    /// label made bold); ContentUnavailableView's icon (48 points: its star and the search's
    /// magnifying glass); the back button OpenSwiftUI draws for a pushed view (body semibold), and the
    /// chevron as an app draws it (body).
    static let cases: [Case] = [
        Case(name: "globe", font: .body, scale: .large),
        Case(name: "arrow.clockwise", font: .headline.weight(.bold), scale: .medium),
        Case(name: "arrow.up.and.down.and.arrow.left.and.right", font: .callout, scale: .medium),
        Case(name: "trophy.fill", font: .headline, scale: .medium),
        Case(name: "play.fill", font: .body.weight(.semibold), scale: .medium),
        Case(name: "pause.fill", font: .body.weight(.semibold), scale: .medium),
        Case(name: "star", font: .body, scale: .medium),
        Case(name: "star", font: .body.weight(.bold), scale: .medium),
        Case(name: "chevron.up.chevron.down", font: .footnote.weight(.semibold), scale: .medium),
        Case(name: "chevron.up.chevron.down", font: .subheadline.weight(.semibold), scale: .small),
        Case(name: "chevron.up.chevron.down", font: .body, scale: .small),
        Case(name: "square.and.arrow.up", font: .body, scale: .medium),
        Case(name: "star", font: .system(size: 48), scale: .medium),
        Case(name: "magnifyingglass", font: .system(size: 48), scale: .medium),
        Case(name: "chevron.backward", font: .body, scale: .medium),
        Case(name: "chevron.backward", font: .body.weight(.semibold), scale: .medium),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(0 ..< Self.cases.count, id: \.self) { index in
                row(Self.cases[index])
            }
        }
        .padding(8)
    }

    private func symbol(_ probe: Case) -> some View {
        Image(systemName: probe.name)
            .imageScale(probe.scale)
            .background(Color(red: 0.6, green: 0.8, blue: 1))
    }

    private var title: some View {
        Text("Hg").background(Color(red: 1, green: 0.9, blue: 0.5))
    }

    private func row(_ probe: Case) -> some View {
        HStack(alignment: .top, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 0) {
                Color(red: 1, green: 0.3, blue: 0.3).frame(width: 3, height: 3)
                symbol(probe)
            }
            Label {
                title
            } icon: {
                symbol(probe)
            }
            VStack {
                symbol(probe)
                title
            }
        }
        .font(probe.font)
    }
}
