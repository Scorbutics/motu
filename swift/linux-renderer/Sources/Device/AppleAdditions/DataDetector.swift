// What iOS's Foundation reads out of a text, and Linux's does not.
import Foundation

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
