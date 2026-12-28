// DateFormatter's days by their distance from today ("Today at 1:07 PM"), which Linux's Foundation says
// nothing of: it writes the date (SwiftyChat's on iOS, motu's run 52295524309). A name of its own, which the hosts
// give an app's sources that ask for it (sources.mjs), as MotuNumberFormatter.
public import Foundation

open class MotuDateFormatter: Foundation.DateFormatter, @unchecked Sendable {
    open override func string(from date: Date) -> String {
        guard doesRelativeDateFormatting, dateStyle != .none, let day = Self.day(of: date, in: locale, calendar, timeZone) else { return super.string(from: date) }
        guard timeStyle != .none else { return day }
        let time = Foundation.DateFormatter()
        time.locale = locale
        time.timeZone = timeZone
        time.dateStyle = .none
        time.timeStyle = timeStyle
        return "\(day) at \(time.string(from: date))"
    }

    open override func string(for obj: Any?) -> String? {
        (obj as? Date).map(string(from:)) ?? super.string(for: obj)
    }

    /// The day's name, in English: another language's are not known here, and its date is written.
    private static func day(of date: Date, in locale: Locale?, _ calendar: Calendar?, _ zone: TimeZone?) -> String? {
        guard (locale ?? .current).language.languageCode == .english else { return nil }
        var calendar = calendar ?? .current
        if let zone { calendar.timeZone = zone }
        guard let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: Date()), to: calendar.startOfDay(for: date)).day else { return nil }
        return switch days {
        case 0: "Today"
        case -1: "Yesterday"
        case 1: "Tomorrow"
        default: nil
        }
    }
}
