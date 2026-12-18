// The lab's redaction probe: not a sample. Each text set plain and redacted as a placeholder, side by
// side, each over a colour fill whose frame the oracle's view tree reports: the plain one's width is
// the lab font's (Inter), the redacted one's is what the placeholder makes of the same characters, at
// the sizes and weights the samples set text in. The last rows wrap and leave a line short, to show
// what a redacted line break keeps.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct RedactionProbe: View {
    struct Case {
        var text: String
        var font: Font
    }

    static let cases: [Case] = [
        Case(text: "L", font: .body),
        Case(text: "i", font: .body),
        Case(text: "W", font: .body),
        Case(text: "Lab", font: .body),
        Case(text: "End", font: .body),
        Case(text: "Lab Lab", font: .body),
        Case(text: "Hamburgefonstiv", font: .body),
        Case(text: "0123456789", font: .body),
        Case(text: "iiiiiiii", font: .body),
        Case(text: "WWWWWWWW", font: .body),
        Case(text: "Lab", font: .caption),
        Case(text: "Lab", font: .footnote),
        Case(text: "Lab", font: .headline),
        Case(text: "Lab", font: .title2.bold()),
        Case(text: "Lab", font: .largeTitle),
        Case(text: "Hamburgefonstiv", font: .largeTitle),
        Case(text: "Hamburgefonstiv", font: .caption2),
        Case(text: "Hamburgefonstiv", font: .subheadline),
        Case(text: "Hamburgefonstiv", font: .callout),
        Case(text: "Hamburgefonstiv", font: .title3),
        Case(text: "Hamburgefonstiv", font: .title),
        Case(text: "Hamburgefonstiv", font: .system(size: 10)),
        Case(text: "Hamburgefonstiv", font: .system(size: 14)),
        Case(text: "Hamburgefonstiv", font: .system(size: 19)),
        Case(text: "Hamburgefonstiv", font: .system(size: 24)),
        Case(text: "Hamburgefonstiv", font: .system(size: 40)),
        Case(text: "Hamburgefonstiv", font: .system(size: 17, weight: .bold)),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(0 ..< Self.cases.count, id: \.self) { index in
                let probe = Self.cases[index]
                HStack(spacing: 8) {
                    Text(probe.text)
                        .font(probe.font)
                        .fixedSize()
                        .background(Color(red: 1, green: 0.9, blue: 0.5))
                    Text(probe.text)
                        .font(probe.font)
                        .fixedSize()
                        .redacted(reason: .placeholder)
                        .background(Color(red: 0.6, green: 0.8, blue: 1))
                }
            }
            Text("Lab Lab Lab Lab Lab Lab Lab")
                .frame(width: 120, alignment: .leading)
                .redacted(reason: .placeholder)
                .background(Color(red: 0.6, green: 0.8, blue: 1))
        }
        .padding(8)
    }
}
