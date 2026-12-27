import Foundation

/// "1h 52m", "1 hour, 52 minutes", "1:52:00": Foundation's formatter, whose class Linux's marks unavailable (an
/// app's file imports this one by name: oracle/apps/sources.mjs). Weeks and below are Foundation's own duration
/// style; years and months, which that has not, are in English. A part of the smallest unit is left out.
open class DateComponentsFormatter: Formatter, @unchecked Sendable {
    public enum UnitsStyle: Int, Sendable { case positional = 0, abbreviated, short, full, spellOut, brief }
    public struct ZeroFormattingBehavior: OptionSet, Sendable {
        public let rawValue: UInt
        public init(rawValue: UInt) { self.rawValue = rawValue }
        public static let `default` = Self(rawValue: 1), dropLeading = Self(rawValue: 2), dropMiddle = Self(rawValue: 4), dropTrailing = Self(rawValue: 8), pad = Self(rawValue: 65536)
        public static let dropAll: Self = [.dropLeading, .dropMiddle, .dropTrailing]
    }
    open var allowedUnits: NSCalendar.Unit = []
    open var unitsStyle: UnitsStyle = .positional
    open var zeroFormattingBehavior: ZeroFormattingBehavior = .default
    open var calendar: Calendar? = .current
    open var referenceDate: Date?
    open var allowsFractionalUnits = false
    open var maximumUnitCount = 0
    open var collapsesLargestUnit = false
    open var includesApproximationPhrase = false
    open var includesTimeRemainingPhrase = false
    open var formattingContext: Formatter.Context = .unknown

    public override init() { super.init() }
    public required init?(coder: NSCoder) { super.init(coder: coder) }

    private static let units: [(unit: NSCalendar.Unit, component: Calendar.Component)] = [(.year, .year), (.month, .month), (.weekOfMonth, .weekOfMonth), (.day, .day), (.hour, .hour), (.minute, .minute), (.second, .second)]

    open func string(from interval: TimeInterval) -> String? {
        let from = referenceDate ?? Date(timeIntervalSinceReferenceDate: 0)
        return interval < 0 ? string(from: from, to: from - interval).map { "-" + $0 } : string(from: from, to: from + interval)
    }
    open func string(from start: Date, to end: Date) -> String? {
        var wanted = Self.units.filter { allowedUnits.contains($0.unit) }
        if wanted.isEmpty { wanted = Self.units.filter { $0.unit != .weekOfMonth } }
        let parts = (calendar ?? .current).dateComponents(Set(wanted.map(\.component)), from: start, to: end)
        return text(wanted.map { ($0.component, parts.value(for: $0.component) ?? 0) })
    }
    open func string(from components: DateComponents) -> String? {
        let wanted = Self.units.filter { allowedUnits.isEmpty || allowedUnits.contains($0.unit) }
        return text(wanted.compactMap { u in components.value(for: u.component).map { (u.component, $0) } })
    }
    open class func localizedString(from components: DateComponents, unitsStyle: UnitsStyle) -> String? { let f = DateComponentsFormatter(); f.unitsStyle = unitsStyle; return f.string(from: components) }
    open override func string(for obj: Any?) -> String? { (obj as? DateComponents).flatMap { string(from: $0) } }

    private func text(_ all: [(component: Calendar.Component, value: Int)]) -> String? {
        guard let smallest = all.last else { return nil }
        // What `default` drops: leading zeros of a position, every zero of a named unit.
        var drop = zeroFormattingBehavior
        if drop.contains(.default) { drop = unitsStyle == .positional ? .dropLeading : .dropAll }
        var parts = all
        let first = parts.firstIndex { $0.value != 0 } ?? parts.count, last = parts.lastIndex { $0.value != 0 } ?? -1
        parts = parts.enumerated().filter { i, p in
            p.value != 0 || !((i < first && drop.contains(.dropLeading)) || (i > last && drop.contains(.dropTrailing)) || (i > first && i < last && drop.contains(.dropMiddle)))
        }.map(\.element)
        if parts.isEmpty { parts = [smallest] }
        if maximumUnitCount > 0 { parts = Array(parts.prefix(maximumUnitCount)) }
        var out: String
        if unitsStyle == .positional {
            // Minutes alone are "5", and so is a lone second under a minute's place: "0:05".
            if parts.count == 1, parts[0].component == .second, all.contains(where: { $0.component == .minute }) { parts.insert((.minute, 0), at: 0) }
            out = parts.enumerated().map { i, p in (i > 0 || drop.contains(.pad)) && [.minute, .second].contains(p.component) ? String(format: "%02d", p.value) : "\(p.value)" }.joined(separator: ":")
        } else { out = parts.map(name).joined(separator: unitsStyle == .abbreviated || unitsStyle == .brief ? " " : ", ") }
        if includesApproximationPhrase { out = "About " + out }
        if includesTimeRemainingPhrase { out += " remaining" }
        return out
    }
    private func name(_ p: (component: Calendar.Component, value: Int)) -> String {
        let (unit, seconds): (Duration.UnitsFormatStyle.Unit, Int)
        switch p.component {
        case .weekOfMonth: (unit, seconds) = (.weeks, 604_800)
        case .day: (unit, seconds) = (.days, 86400)
        case .hour: (unit, seconds) = (.hours, 3600)
        case .minute: (unit, seconds) = (.minutes, 60)
        case .second: (unit, seconds) = (.seconds, 1)
        default:
            let year = p.component == .year, many = p.value == 1 ? "" : "s"
            return switch unitsStyle {
            case .abbreviated: "\(p.value)\(year ? "y" : "mo")"
            case .brief: "\(p.value)\(year ? "yr" : "mo")"
            case .short: "\(p.value) \(year ? "yr" : "mth")\(many)"
            default: "\(p.value) \(year ? "year" : "month")\(many)"
            }
        }
        if unitsStyle == .spellOut {
            let words = NumberFormatter(); words.numberStyle = .spellOut
            let wide = Duration.seconds(p.value * seconds).formatted(.units(allowed: [unit], width: .wide))
            return (words.string(from: NSNumber(value: p.value)) ?? "\(p.value)") + wide.drop { $0 != " " }
        }
        let width: Duration.UnitsFormatStyle.UnitWidth = switch unitsStyle { case .abbreviated: .narrow; case .short, .brief: .abbreviated; default: .wide }
        let text = Duration.seconds(p.value * seconds).formatted(.units(allowed: [unit], width: width))
        return unitsStyle == .brief ? text.replacingOccurrences(of: " ", with: "") : text
    }
}

/// The time between two dates in units of the calendar's: iOS's `Date.ComponentsFormatStyle`, a name Linux's Foundation
/// has for a type of its own that says nothing. Units of none are left out; of nothing at all the smallest says so
/// ("0 days": motu's recording of maby, run 51936490132).
public struct DateComponentsStyle: FormatStyle, Sendable {
    public enum Style: Hashable, Codable, Sendable { case wide, abbreviated, condensedAbbreviated, narrow, spellOut }
    public enum Field: Hashable, Codable, Sendable { case year, month, week, day, hour, minute, second }
    public var style: Style
    public var fields: Set<Field>?
    public var calendar: Calendar = .autoupdatingCurrent
    public var isPositive = true

    public func format(_ range: Range<Date>) -> String {
        let formatter = DateComponentsFormatter()
        formatter.calendar = calendar
        formatter.unitsStyle = switch style { case .wide: .full; case .abbreviated, .condensedAbbreviated: .short; case .narrow: .abbreviated; case .spellOut: .spellOut }
        let units: [Field: NSCalendar.Unit] = [.year: .year, .month: .month, .week: .weekOfMonth, .day: .day, .hour: .hour, .minute: .minute, .second: .second]
        // All fields but weeks, unless they are asked for.
        formatter.allowedUnits = NSCalendar.Unit((fields ?? []).compactMap { units[$0] })
        let text = formatter.string(from: range.lowerBound, to: range.upperBound) ?? ""
        return style == .condensedAbbreviated ? text.replacingOccurrences(of: ",", with: "") : text
    }
}

extension FormatStyle where Self == DateComponentsStyle {
    /// `(birthday ..< .now).formatted(.components(style: .wide, fields: [.year, .month]))`.
    public static func components(style: DateComponentsStyle.Style, fields: Set<DateComponentsStyle.Field>? = nil) -> Self { Self(style: style, fields: fields) }
}

// MARK: - Measurements

public struct MeasurementFormatUnitUsage<UnitType: Dimension>: Hashable, Codable, Sendable {
    let name: String
    /// As given. Any other usage would choose the unit people of the locale use: not here, the unit stays.
    public static var asProvided: Self { Self(name: "asProvided") }
    public static var general: Self { Self(name: "general") }
}

extension Measurement where UnitType: Dimension {
    /// A measurement in words, with its unit's symbol whatever the width ("45°", "3 km"): Linux's Foundation has
    /// no names for units.
    public struct FormatStyle: Foundation.FormatStyle, Sendable {
        public struct UnitWidth: Hashable, Codable, Sendable { let name: String; public static var wide: Self { Self(name: "wide") }; public static var abbreviated: Self { Self(name: "abbreviated") }; public static var narrow: Self { Self(name: "narrow") } }
        public var width: UnitWidth
        public var locale: Locale
        public var usage: MeasurementFormatUnitUsage<UnitType>?
        public var numberFormatStyle: FloatingPointFormatStyle<Double>?
        public init(width: UnitWidth, locale: Locale = .autoupdatingCurrent, usage: MeasurementFormatUnitUsage<UnitType> = .general, numberFormatStyle: FloatingPointFormatStyle<Double>? = nil) { self.width = width; self.locale = locale; self.usage = usage; self.numberFormatStyle = numberFormatStyle }
        public func format(_ value: Measurement<UnitType>) -> String {
            let number = value.value.formatted((numberFormatStyle ?? .number).locale(locale)), symbol = value.unit.symbol
            // Degrees touch their number, as does any symbol when narrow.
            return number + (symbol.hasPrefix("°") || width == .narrow ? "" : " ") + symbol
        }
        public func locale(_ locale: Locale) -> Self { var s = self; s.locale = locale; return s }
    }
    public func formatted() -> String { FormatStyle(width: .abbreviated).format(self) }
    public func formatted<S: Foundation.FormatStyle>(_ style: S) -> S.FormatOutput where S.FormatInput == Measurement<UnitType> { style.format(self) }
}
extension FormatStyle {
    public static func measurement<U: Dimension>(width: Measurement<U>.FormatStyle.UnitWidth, usage: MeasurementFormatUnitUsage<U> = .general, numberFormatStyle: FloatingPointFormatStyle<Double>? = nil) -> Self where Self == Measurement<U>.FormatStyle { Self(width: width, usage: usage, numberFormatStyle: numberFormatStyle) }
}

// MARK: - Clock

public typealias CFAbsoluteTime = Double
public func CFAbsoluteTimeGetCurrent() -> CFAbsoluteTime { Date().timeIntervalSinceReferenceDate }
