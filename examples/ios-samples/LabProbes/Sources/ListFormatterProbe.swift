// The lab's list-formatter probe: not a sample. ListFormatter (Foundation on iOS; AppleAdditions on
// Linux, which has none) joining zero to four names in each of five locales, and the current locale's
// class method: the text of this frame is the platform's list pattern, which the Linux one must match.
#if OpenSwiftUI
import AppleAdditions
import OpenSwiftUI
#else
import SwiftUI
#endif
import Foundation

struct ListFormatterProbe: View {
    static let locales = ["en_US", "fr_FR", "de_DE", "es_ES", "it_IT"]
    static let names = ["Ana", "Ben", "Cleo", "Dev"]

    static func joined(_ locale: String, _ count: Int) -> String {
        let formatter = ListFormatter()
        formatter.locale = Locale(identifier: locale)
        return formatter.string(from: Array(names.prefix(count))) ?? "nil"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(Self.locales, id: \.self) { locale in
                ForEach(0 ..< 5, id: \.self) { count in
                    Text("\(locale) \(count): [\(Self.joined(locale, count))]").font(.caption)
                }
            }
            Text("current: [\(ListFormatter.localizedString(byJoining: ["x", "y", "z"]))]").font(.caption)
        }
        .padding()
    }
}
