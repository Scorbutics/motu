// What iOS's Foundation reads out of a text, and Linux's does not.
import Foundation

extension NSTextCheckingResult {
    /// What a detector finds in a match: a regular expression's has none, and no detector finds anything here.
    public var date: Date? { nil }
    public var timeZone: TimeZone? { nil }
    public var duration: TimeInterval { 0 }
    public var url: URL? { nil }
    public var phoneNumber: String? { nil }
    public var addressComponents: [NSTextCheckingKey: String]? { nil }
}
public struct NSTextCheckingKey: Hashable, Sendable { public let rawValue: String; public init(rawValue: String) { self.rawValue = rawValue } }

public typealias NSTextCheckingTypes = UInt64
public let NSTextCheckingAllTypes: NSTextCheckingTypes = .max
/// Finds dates, addresses, links and phone numbers on iOS. Nothing is detected here.
open class NSDataDetector: NSObject {
    public let checkingTypes: NSTextCheckingTypes
    public init(types checkingTypes: NSTextCheckingTypes) throws { self.checkingTypes = checkingTypes }
    open func matches(in string: String, options: NSRegularExpression.MatchingOptions = [], range: NSRange) -> [NSTextCheckingResult] { [] }
    open func firstMatch(in string: String, options: NSRegularExpression.MatchingOptions = [], range: NSRange) -> NSTextCheckingResult? { nil }
    open func numberOfMatches(in string: String, options: NSRegularExpression.MatchingOptions = [], range: NSRange) -> Int { 0 }
}
