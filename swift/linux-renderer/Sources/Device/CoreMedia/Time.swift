// Time as Core Media counts it, by its documentation: a whole number of parts of a second, exact while the parts of two
// can be made the same, and said to be rounded when they cannot. What nobody answers is zero, not a time that is none.
import AppleStubs
import Foundation

private let maximumScale: Int128 = 0x7fff_ffff
extension CMTime: Comparable, Hashable, StubDefault {
    public static var stubDefault: CMTime { .zero }
    public static var zero: CMTime { CMTime(value: 0, timescale: 1) }
    public static var invalid: CMTime { CMTime(value: 0, timescale: 0, flags: [], epoch: 0) }
    public static var indefinite: CMTime { CMTime(value: 0, timescale: 0, flags: [.valid, .indefinite], epoch: 0) }
    public static var positiveInfinity: CMTime { CMTime(value: 0, timescale: 0, flags: [.valid, .positiveInfinity], epoch: 0) }
    public static var negativeInfinity: CMTime { CMTime(value: 0, timescale: 0, flags: [.valid, .negativeInfinity], epoch: 0) }

    public init(value: CMTimeValue, timescale: CMTimeScale) { self.init(value: value, timescale: timescale, flags: timescale > 0 ? .valid : [], epoch: 0) }
    public init(seconds: Double, preferredTimescale: CMTimeScale) {
        guard preferredTimescale > 0, !seconds.isNaN else { self = .invalid; return }
        guard seconds.isFinite else { self = seconds > 0 ? .positiveInfinity : .negativeInfinity; return }
        // A scale its value would not fit is made smaller.
        var scale = preferredTimescale; while scale > 1, abs(seconds * Double(scale)) >= 0x1p62 { scale /= 2 }
        let parts = seconds * Double(scale); guard abs(parts) < 0x1p63 else { self = seconds > 0 ? .positiveInfinity : .negativeInfinity; return }
        let whole = parts.rounded(); self.init(value: Int64(whole), timescale: scale, flags: whole == parts ? .valid : [.valid, .hasBeenRounded], epoch: 0)
    }
    fileprivate init(_ value: Int128, _ scale: Int128, rounded: Bool, epoch: Int64 = 0) {
        var value = value, scale = scale, rounded = rounded
        if scale > maximumScale { let exact = value * maximumScale; let (q, r) = exact.quotientAndRemainder(dividingBy: scale); rounded = rounded || r != 0; value = q + (abs(r) * 2 >= scale ? (exact < 0 ? -1 : 1) : 0); scale = maximumScale }
        guard let v = Int64(exactly: value) else { self = value > 0 ? .positiveInfinity : .negativeInfinity; return }
        self.init(value: v, timescale: Int32(scale), flags: rounded ? [.valid, .hasBeenRounded] : .valid, epoch: epoch)
    }

    public var isValid: Bool { flags.contains(.valid) }
    public var isPositiveInfinity: Bool { isValid && flags.contains(.positiveInfinity) }
    public var isNegativeInfinity: Bool { isValid && flags.contains(.negativeInfinity) }
    public var isIndefinite: Bool { isValid && flags.contains(.indefinite) }
    public var isNumeric: Bool { isValid && flags.isDisjoint(with: [.positiveInfinity, .negativeInfinity, .indefinite]) }
    public var hasBeenRounded: Bool { isNumeric && flags.contains(.hasBeenRounded) }
    public var seconds: Double { isNumeric ? Double(value) / Double(timescale) : isPositiveInfinity ? .infinity : isNegativeInfinity ? -.infinity : .nan }

    public func convertScale(_ newTimescale: Int32, method: CMTimeRoundingMethod) -> CMTime {
        guard isNumeric else { return self }; guard newTimescale > 0 else { return .invalid }
        let exact = Int128(value) * Int128(newTimescale), (q, r) = exact.quotientAndRemainder(dividingBy: Int128(timescale)), away: Int128 = exact < 0 ? -1 : 1
        var v = q
        if r != 0 { switch method {
        case .roundTowardZero: break
        case .roundAwayFromZero: v += away
        case .quickTime: if newTimescale > timescale || (v == 0 && exact < 0) { v += away }
        case .roundTowardPositiveInfinity: if exact > 0 { v += 1 }
        case .roundTowardNegativeInfinity: if exact < 0 { v -= 1 }
        default: if abs(r) * 2 >= Int128(timescale) { v += away }
        } }
        return CMTime(v, Int128(newTimescale), rounded: hasBeenRounded || r != 0, epoch: epoch)
    }

    /// Two times by parts of the same size.
    private static func alike(_ a: CMTime, _ b: CMTime) -> (Int128, Int128, Int128) {
        var x = a.timescale, y = b.timescale; while y != 0 { (x, y) = (y, x % y) }
        let scale = Int128(a.timescale) / Int128(x) * Int128(b.timescale)
        return (Int128(a.value) * (scale / Int128(a.timescale)), Int128(b.value) * (scale / Int128(b.timescale)), scale)
    }
    private static func sum(_ a: CMTime, _ b: CMTime, _ sign: Int128) -> CMTime {
        guard a.isValid, b.isValid else { return .invalid }
        if a.isIndefinite || b.isIndefinite { return .indefinite }
        let up = a.isPositiveInfinity || (sign > 0 ? b.isPositiveInfinity : b.isNegativeInfinity), down = a.isNegativeInfinity || (sign > 0 ? b.isNegativeInfinity : b.isPositiveInfinity)
        if up || down { return up && down ? .invalid : up ? .positiveInfinity : .negativeInfinity }
        let (x, y, scale) = alike(a, b)
        return CMTime(x + sign * y, scale, rounded: a.hasBeenRounded || b.hasBeenRounded, epoch: a.epoch == b.epoch ? (sign > 0 ? a.epoch : 0) : a.epoch)
    }
    public static func + (addend1: CMTime, addend2: CMTime) -> CMTime { sum(addend1, addend2, 1) }
    public static func - (minuend: CMTime, subtrahend: CMTime) -> CMTime { sum(minuend, subtrahend, -1) }

    /// Minus infinity, the numbers, infinity, the indefinite, and what is no time, in this order.
    fileprivate static func order(_ a: CMTime, _ b: CMTime) -> Int32 {
        func kind(_ t: CMTime) -> Int32 { !t.isValid ? 4 : t.isIndefinite ? 3 : t.isPositiveInfinity ? 2 : t.isNegativeInfinity ? 0 : 1 }
        guard kind(a) == 1, kind(b) == 1 else { return (kind(a) - kind(b)).signum() }
        if a.epoch != b.epoch { return a.epoch < b.epoch ? -1 : 1 }
        let (x, y, _) = alike(a, b); return x < y ? -1 : x > y ? 1 : 0
    }
    public static func < (time1: CMTime, time2: CMTime) -> Bool { order(time1, time2) < 0 }
    public static func <= (time1: CMTime, time2: CMTime) -> Bool { order(time1, time2) <= 0 }
    public static func > (time1: CMTime, time2: CMTime) -> Bool { order(time1, time2) > 0 }
    public static func >= (time1: CMTime, time2: CMTime) -> Bool { order(time1, time2) >= 0 }
    public static func == (time1: CMTime, time2: CMTime) -> Bool { order(time1, time2) == 0 }
    public static func != (time1: CMTime, time2: CMTime) -> Bool { order(time1, time2) != 0 }
    public func hash(into hasher: inout Hasher) { hasher.combine(isNumeric ? seconds : Double(flags.rawValue)) }
    public var hashValue: Int { var h = Hasher(); hash(into: &h); return h.finalize() }
    fileprivate func scaled(_ by: Int128, _ over: Int128) -> CMTime {
        guard isNumeric else { return isValid && !isIndefinite && by * over < 0 ? (isPositiveInfinity ? .negativeInfinity : .positiveInfinity) : self }
        guard over != 0 else { return .invalid }
        let top = Int128(value) * by * (over < 0 ? -1 : 1), under = abs(over); var a = abs(top), b = under; while b != 0 { (a, b) = (b, a % b) }
        let g = max(a, 1); return CMTime(top / g, Int128(timescale) * (under / g), rounded: hasBeenRounded, epoch: epoch)
    }
}
public var kCMTimeMaxTimescale: Int { 0x7fff_ffff }
public func CMTimeMake(value: Int64, timescale: Int32) -> CMTime { CMTime(value: value, timescale: timescale) }
public func CMTimeMakeWithEpoch(value: Int64, timescale: Int32, epoch: Int64) -> CMTime { var t = CMTime(value: value, timescale: timescale); t.epoch = epoch; return t }
public func CMTimeMakeWithSeconds(_ seconds: Float64, preferredTimescale: Int32) -> CMTime { CMTime(seconds: seconds, preferredTimescale: preferredTimescale) }
public func CMTimeGetSeconds(_ time: CMTime) -> Float64 { time.seconds }
public func CMTimeConvertScale(_ time: CMTime, timescale newTimescale: Int32, method: CMTimeRoundingMethod) -> CMTime { time.convertScale(newTimescale, method: method) }
public func CMTimeAdd(_ lhs: CMTime, _ rhs: CMTime) -> CMTime { lhs + rhs }
public func CMTimeSubtract(_ lhs: CMTime, _ rhs: CMTime) -> CMTime { lhs - rhs }
public func CMTimeMultiply(_ time: CMTime, multiplier: Int32) -> CMTime { time.scaled(Int128(multiplier), 1) }
public func CMTimeMultiplyByRatio(_ time: CMTime, multiplier: Int32, divisor: Int32) -> CMTime { time.scaled(Int128(multiplier), Int128(divisor)) }
public func CMTimeMultiplyByFloat64(_ time: CMTime, multiplier: Float64) -> CMTime { time.isNumeric ? CMTime(seconds: time.seconds * multiplier, preferredTimescale: max(time.timescale, 65536)) : time }
public func CMTimeCompare(_ time1: CMTime, _ time2: CMTime) -> Int32 { CMTime.order(time1, time2) }
public func CMTimeMinimum(_ time1: CMTime, _ time2: CMTime) -> CMTime { time2 < time1 ? time2 : time1 }
public func CMTimeMaximum(_ time1: CMTime, _ time2: CMTime) -> CMTime { time2 > time1 ? time2 : time1 }
public func CMTimeAbsoluteValue(_ time: CMTime) -> CMTime { time < .zero ? time.scaled(-1, 1) : time }

extension CMTimeRange: Hashable {
    public static var zero: CMTimeRange { CMTimeRange(start: .zero, duration: .zero) }
    public static var invalid: CMTimeRange { CMTimeRange(start: .invalid, duration: .invalid) }
    public init(start: CMTime, end: CMTime) { self.init(start: start, duration: end - start) }
    public var isValid: Bool { start.isValid && duration.isValid && duration.epoch == 0 && duration >= .zero }
    public var isIndefinite: Bool { isValid && (start.isIndefinite || duration.isIndefinite) }
    public var isEmpty: Bool { isValid && duration == .zero }
    public var end: CMTime { start + duration }
    public func containsTime(_ time: CMTime) -> Bool { isValid && time.isValid && time >= start && time < end }
    public func containsTimeRange(_ range: CMTimeRange) -> Bool { isValid && range.isValid && range.start >= start && range.end <= end }
    public func union(_ otherRange: CMTimeRange) -> CMTimeRange {
        guard isValid, !isEmpty else { return otherRange }; guard otherRange.isValid, !otherRange.isEmpty else { return self }
        return CMTimeRange(start: CMTimeMinimum(start, otherRange.start), end: CMTimeMaximum(end, otherRange.end))
    }
    public func intersection(_ otherRange: CMTimeRange) -> CMTimeRange {
        guard isValid, otherRange.isValid else { return .invalid }
        let from = CMTimeMaximum(start, otherRange.start), to = CMTimeMinimum(end, otherRange.end); return from < to ? CMTimeRange(start: from, end: to) : .zero
    }
    public static func == (range1: CMTimeRange, range2: CMTimeRange) -> Bool { range1.start == range2.start && range1.duration == range2.duration }
    public static func != (range1: CMTimeRange, range2: CMTimeRange) -> Bool { !(range1 == range2) }
    public func hash(into hasher: inout Hasher) { hasher.combine(start); hasher.combine(duration) }
    public var hashValue: Int { var h = Hasher(); hash(into: &h); return h.finalize() }
}
public func CMTimeRangeMake(start: CMTime, duration: CMTime) -> CMTimeRange { CMTimeRange(start: start, duration: duration) }
public func CMTimeRangeFromTimeToTime(start: CMTime, end: CMTime) -> CMTimeRange { CMTimeRange(start: start, end: end) }
public func CMTimeRangeGetEnd(_ range: CMTimeRange) -> CMTime { range.end }
public func CMTimeRangeGetUnion(_ range: CMTimeRange, otherRange: CMTimeRange) -> CMTimeRange { range.union(otherRange) }
public func CMTimeRangeGetIntersection(_ range: CMTimeRange, otherRange: CMTimeRange) -> CMTimeRange { range.intersection(otherRange) }
public func CMTimeRangeEqual(_ range1: CMTimeRange, _ range2: CMTimeRange) -> Bool { range1 == range2 }
public func CMTimeRangeContainsTime(_ range: CMTimeRange, time: CMTime) -> Bool { range.containsTime(time) }
public func CMTimeRangeContainsTimeRange(_ range: CMTimeRange, otherRange: CMTimeRange) -> Bool { range.containsTimeRange(otherRange) }
