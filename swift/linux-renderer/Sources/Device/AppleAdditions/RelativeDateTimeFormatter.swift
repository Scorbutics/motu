import Foundation

/// "3 days ago", "in 2 hours", "yesterday": Foundation's relative format style, which Linux has, behind
/// the formatter's face.
open class RelativeDateTimeFormatter: Formatter, @unchecked Sendable {
    public enum DateTimeStyle: Int, Sendable { case numeric, named }
    public enum UnitsStyle: Int, Sendable { case full, spellOut, short, abbreviated }
    open var dateTimeStyle: DateTimeStyle = .numeric
    open var unitsStyle: UnitsStyle = .full
    open var formattingContext: Formatter.Context = .unknown
    open var calendar: Calendar! = .current
    open var locale: Locale! = .current

    public override init() { super.init() }
    public required init?(coder: NSCoder) { super.init(coder: coder) }

    open func localizedString(for date: Date, relativeTo reference: Date) -> String {
        let units: Date.RelativeFormatStyle.UnitsStyle = switch unitsStyle {
        case .full: .wide
        case .spellOut: .spellOut
        case .short: .abbreviated
        case .abbreviated: .narrow
        }
        let style = Date.RelativeFormatStyle(presentation: dateTimeStyle == .named ? .named : .numeric, unitsStyle: units, locale: locale, calendar: calendar)
        // The style measures from now: the same interval from there.
        return style.format(Date().addingTimeInterval(date.timeIntervalSince(reference)))
    }
    open func localizedString(fromTimeInterval interval: TimeInterval) -> String { localizedString(for: Date().addingTimeInterval(interval), relativeTo: Date()) }
    open func localizedString(from components: DateComponents) -> String {
        let now = Date()
        return localizedString(for: calendar.date(byAdding: components, to: now) ?? now, relativeTo: now)
    }
    open override func string(for object: Any?) -> String? { (object as? Date).map { localizedString(for: $0, relativeTo: Date()) } }
}
