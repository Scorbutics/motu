// Foundation's localized strings as iOS 15 and 16 write them, which Linux's Foundation lacks:
// String(localized:), String.LocalizationValue, LocalizedStringResource. The text is the bundle's
// (Localizable.strings), its arguments in their places; without a translation, the key itself.
import Foundation

extension String {
    /// A key with arguments: `"\(count) items"` is the key `%lld items` and its count.
    public struct LocalizationValue: Equatable, Sendable, ExpressibleByStringInterpolation {
        public var key: String
        var arguments: [String]
        /// The arguments that keep their attributes, by place.
        var attributed: [Int: AttributedString] = [:]

        public init(_ value: String) { key = value; arguments = [] }
        public init(stringLiteral value: String) { self.init(value) }
        public init(stringInterpolation: StringInterpolation) { key = stringInterpolation.key; arguments = stringInterpolation.arguments; attributed = stringInterpolation.attributed }

        public struct StringInterpolation: StringInterpolationProtocol, Sendable {
            var key = ""
            var arguments: [String] = []
            var attributed: [Int: AttributedString] = [:]
            public init(literalCapacity: Int, interpolationCount: Int) {}
            public mutating func appendLiteral(_ literal: String) { key += literal.replacingOccurrences(of: "%", with: "%%") }
            private mutating func append(_ specifier: String, _ text: String) { key += specifier; arguments.append(text) }
            public mutating func appendInterpolation(_ value: String) { append("%@", value) }
            public mutating func appendInterpolation(_ value: AttributedString) { attributed[arguments.count] = value; append("%@", String(value.characters)) }
            public mutating func appendInterpolation(_ value: Substring) { append("%@", String(value)) }
            public mutating func appendInterpolation(_ value: Int) { append("%lld", String(value)) }
            public mutating func appendInterpolation(_ value: Double) { append("%lf", String(format: "%f", value)) }
            public mutating func appendInterpolation(_ value: LocalizedStringResource) { append("%@", String(localized: value)) }
            public mutating func appendInterpolation<F: FormatStyle>(_ value: F.FormatInput, format: F) where F.FormatOutput == String { append("%@", format.format(value)) }
            @_disfavoredOverload public mutating func appendInterpolation<T>(_ value: T) { append("%@", String(describing: value)) }
        }

        /// The value's text for a translated format: each specifier (`%@`, `%lld`, `%2$@`) its argument.
        func text(_ format: String) -> String { String(pieces(format).map { piece in piece.argument.map { arguments[$0] } ?? piece.text }.joined()) }
        func attributedText(_ format: String) -> AttributedString {
            pieces(format).reduce(into: AttributedString()) { out, piece in
                out += piece.argument.map { attributed[$0] ?? AttributedString(arguments[$0]) } ?? AttributedString(piece.text)
            }
        }
        /// A format as its literal texts and its arguments' places.
        private func pieces(_ format: String) -> [(text: String, argument: Int?)] {
            var pieces: [(text: String, argument: Int?)] = []
            // A key without arguments is written as it is, its literal percents doubled.
            var out = "", next = 0, i = format.startIndex
            while i < format.endIndex {
                guard format[i] == "%" else { out.append(format[i]); i = format.index(after: i); continue }
                var j = format.index(after: i), spec = ""
                while j < format.endIndex, !"@dufgx%".contains(format[j]) { spec.append(format[j]); j = format.index(after: j) }
                guard j < format.endIndex else { out += format[i...]; break }
                if format[j] == "%" { out.append("%") } else {
                    let at = spec.contains("$") ? (Int(spec.prefix { $0.isNumber }) ?? 1) - 1 : next
                    if arguments.indices.contains(at) { pieces.append((out, nil)); pieces.append(("", at)); out = "" }
                    next += 1
                }
                i = format.index(after: j)
            }
            return pieces + [(out, nil)]
        }
    }

    public init(localized key: LocalizationValue, table: String? = nil, bundle: Bundle? = nil, locale: Locale = .current, comment: StaticString? = nil) {
        self = key.text((bundle ?? .main).localizedString(forKey: key.key, value: key.key, table: table))
    }

    public init(localized key: StaticString, defaultValue: LocalizationValue, table: String? = nil, bundle: Bundle? = nil, locale: Locale = .current, comment: StaticString? = nil) {
        self = defaultValue.text((bundle ?? .main).localizedString(forKey: "\(key)", value: defaultValue.key, table: table))
    }

    public init(localized resource: LocalizedStringResource) {
        self = resource.defaultValue.text(resource.bundle.bundle.localizedString(forKey: resource.key, value: resource.defaultValue.key, table: resource.table))
    }
}

public struct LocalizedStringResource: Equatable, Sendable, ExpressibleByStringInterpolation, CustomLocalizedStringResourceConvertible {
    public enum BundleDescription: Equatable, Sendable {
        case main
        case forClass(AnyClass)
        case atURL(URL)

        public static func == (a: BundleDescription, b: BundleDescription) -> Bool {
            switch (a, b) {
            case (.main, .main): return true
            case let (.forClass(x), .forClass(y)): return x == y
            case let (.atURL(x), .atURL(y)): return x == y
            default: return false
            }
        }
        var bundle: Bundle {
            switch self {
            case .main: return .main
            case let .forClass(c): return Bundle(for: c)
            case let .atURL(url): return Bundle(url: url) ?? .main
            }
        }
    }

    public let key: String
    public let defaultValue: String.LocalizationValue
    public let table: String?
    public var locale: Locale
    public let bundle: BundleDescription

    public init(_ key: StaticString, defaultValue: String.LocalizationValue, table: String? = nil, locale: Locale = .current, bundle: BundleDescription = .main, comment: StaticString? = nil) {
        self.key = "\(key)"; self.defaultValue = defaultValue; self.table = table; self.locale = locale; self.bundle = bundle
    }
    public init(_ keyAndValue: String.LocalizationValue, table: String? = nil, locale: Locale = .current, bundle: BundleDescription = .main, comment: StaticString? = nil) {
        key = keyAndValue.key; defaultValue = keyAndValue; self.table = table; self.locale = locale; self.bundle = bundle
    }
    public init(stringLiteral value: String) { self.init(String.LocalizationValue(value)) }
    public init(stringInterpolation: String.LocalizationValue.StringInterpolation) { self.init(String.LocalizationValue(stringInterpolation: stringInterpolation)) }

    public var localizedStringResource: LocalizedStringResource { self }
}

public protocol CustomLocalizedStringResourceConvertible {
    var localizedStringResource: LocalizedStringResource { get }
}

extension AttributedString {
    /// The translation with its arguments' attributes kept. (Its Markdown is not read here.)
    public init(localized key: String.LocalizationValue, options: String.LocalizationOptions? = nil, table: String? = nil, bundle: Bundle? = nil, locale: Locale? = nil, comment: StaticString? = nil) {
        self = key.attributedText((bundle ?? .main).localizedString(forKey: key.key, value: key.key, table: table))
    }
    public init(localized resource: LocalizedStringResource) {
        self = resource.defaultValue.attributedText(resource.bundle.bundle.localizedString(forKey: resource.key, value: resource.defaultValue.key, table: resource.table))
    }
}
extension String { public struct LocalizationOptions: Sendable { public init() {} } }
