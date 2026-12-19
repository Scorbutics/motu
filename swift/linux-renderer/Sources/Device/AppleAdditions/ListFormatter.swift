// ListFormatter, which Foundation has on iOS and swift-corelibs-foundation does not (kind C in
// docs/proposals/ios-apple-stubs.md: computation, done for real). Joins items as the locale's list
// pattern says: CLDR's "standard" list patterns (Unicode's data), for the languages here; others use
// English's. Checked against the oracle by LabProbes/Sources/ListFormatterProbe.swift.
import Foundation

open class ListFormatter: Formatter {
    /// The locale whose list pattern joins the items; nil: the current one.
    open var locale: Locale! = nil
    /// What formats each item that is not a string; nil: its description.
    open var itemFormatter: Formatter?

    public override init() { super.init() }
    public required init?(coder: NSCoder) { super.init(coder: coder) }

    /// `strings` joined as the current locale's list pattern says.
    open class func localizedString(byJoining strings: [String]) -> String {
        ListFormatter().string(from: strings) ?? ""
    }

    open func string(from items: [Any]) -> String? {
        let texts = items.map { item -> String in
            if let s = item as? String { return s }
            if let f = itemFormatter, let s = f.string(for: item) { return s }
            return String(describing: item)
        }
        return Self.join(texts, Self.pattern(for: locale ?? .current))
    }

    open override func string(for obj: Any?) -> String? {
        guard let items = obj as? [Any] else { return nil }
        return string(from: items)
    }

    /// CLDR's standard list pattern: two items, then start, middle and end of three or more ({0}, {1}).
    struct Pattern { var two, start, middle, end: String }

    static let patterns: [String: Pattern] = [
        "en": Pattern(two: "{0} and {1}", start: "{0}, {1}", middle: "{0}, {1}", end: "{0}, and {1}"),
        "fr": Pattern(two: "{0} et {1}", start: "{0}, {1}", middle: "{0}, {1}", end: "{0} et {1}"),
        "de": Pattern(two: "{0} und {1}", start: "{0}, {1}", middle: "{0}, {1}", end: "{0} und {1}"),
        "es": Pattern(two: "{0} y {1}", start: "{0}, {1}", middle: "{0}, {1}", end: "{0} y {1}"),
        "it": Pattern(two: "{0} e {1}", start: "{0}, {1}", middle: "{0}, {1}", end: "{0} e {1}"),
    ]

    static func pattern(for locale: Locale) -> Pattern {
        let language = locale.identifier.split(whereSeparator: { $0 == "_" || $0 == "-" }).first.map(String.init) ?? "en"
        return patterns[language] ?? patterns["en"]!
    }

    static func apply(_ p: String, _ a: String, _ b: String) -> String {
        p.replacingOccurrences(of: "{0}", with: a).replacingOccurrences(of: "{1}", with: b)
    }

    static func join(_ items: [String], _ p: Pattern) -> String {
        switch items.count {
        case 0: return ""
        case 1: return items[0]
        case 2: return apply(p.two, items[0], items[1])
        default:
            // CLDR builds from the end: end(n-2, n-1), then middle(…), then start(0, …).
            var tail = apply(p.end, items[items.count - 2], items[items.count - 1])
            for i in stride(from: items.count - 3, through: 1, by: -1) { tail = apply(p.middle, items[i], tail) }
            return apply(p.start, items[0], tail)
        }
    }
}
