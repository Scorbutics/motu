// The lab's font-fallback probe: not a sample. Text set in a custom font the app does not have
// (Font.custom with a name no font carries), over the same text in the system font at that size,
// each over a colour fill whose frame the oracle's view tree reports: the widths and heights say
// which font, size and line height the platform falls back to, for a fixed size and for sizes that
// follow Dynamic Type relative to a text style.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct FontFallbackProbe: View {
    struct Case {
        var custom: Font
        var system: Font
    }

    static let missing = "LabNoSuchFont"

    static let cases: [Case] = [8, 11, 13, 17, 22, 34].flatMap { (size: CGFloat) -> [Case] in
        [
            Case(custom: .custom(missing, size: size), system: .system(size: size)),
            Case(custom: .custom(missing, fixedSize: size), system: .system(size: size)),
            Case(custom: .custom(missing, size: size).bold(), system: .system(size: size, weight: .bold)),
            Case(custom: .custom(missing, size: size).italic(), system: .system(size: size).italic()),
        ]
    } + [
        Case(custom: .custom(missing, size: 8, relativeTo: .body), system: .body),
        Case(custom: .custom(missing, size: 17, relativeTo: .title), system: .title),
        Case(custom: .custom(missing, size: 17, relativeTo: .caption), system: .caption),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(0 ..< Self.cases.count, id: \.self) { index in
                VStack(alignment: .leading, spacing: 1) {
                    Text("Hamburgefonstiv 0123")
                        .font(Self.cases[index].custom)
                        .fixedSize()
                        .background(Color(red: 1, green: 0.9, blue: 0.5))
                    Text("Hamburgefonstiv 0123")
                        .font(Self.cases[index].system)
                        .fixedSize()
                        .background(Color(red: 0.6, green: 0.8, blue: 1))
                }
            }
        }
        .padding(8)
    }
}
