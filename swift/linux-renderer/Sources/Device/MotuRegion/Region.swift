import Foundation

// The device's language and region: the simulator's, US English. Linux's Foundation has no such setting and always says
// "en_001" (dates as 25/12/2026, money as ¤3.50, weeks from Monday), for what it formats by itself too. These take the place
// of its own answers in the whole process: a program's symbols come before its libraries'.

private let region = Locale(identifier: "en_US")

private var calendar: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.locale = region
    calendar.timeZone = .current
    return calendar
}

@_silgen_name("$s20FoundationEssentials6LocaleV7currentACvgZ")
public func _motuCurrentLocale() -> Locale { region }

@_silgen_name("$s20FoundationEssentials6LocaleV19autoupdatingCurrentACvgZ")
public func _motuAutoupdatingLocale() -> Locale { region }

@_silgen_name("$s20FoundationEssentials6LocaleV18preferredLanguagesSaySSGvgZ")
public func _motuPreferredLanguages() -> [String] { ["en-US"] }

@_silgen_name("$s20FoundationEssentials8CalendarV7currentACvgZ")
public func _motuCurrentCalendar() -> Calendar { calendar }

@_silgen_name("$s20FoundationEssentials8CalendarV19autoupdatingCurrentACvgZ")
public func _motuAutoupdatingCalendar() -> Calendar { calendar }
