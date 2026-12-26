// HealthKit's units and quantities, for real: an amount asked for in another unit is converted. From their
// documentation: a unit is a product of powers of base units, by the names its string takes ("mg/dL", "count/min",
// "ml/(kg*min)").
public import Foundation

public enum HKMetricPrefix: Int, Sendable {
    case none = 0, femto = 13, pico = 1, nano, micro, milli, centi, deci, deca, hecto, kilo, mega, giga, tera
    var symbol: String { switch self { case .none: ""; case .femto: "f"; case .pico: "p"; case .nano: "n"; case .micro: "mc"; case .milli: "m"; case .centi: "c"; case .deci: "d"; case .deca: "da"; case .hecto: "h"; case .kilo: "k"; case .mega: "M"; case .giga: "G"; case .tera: "T" } }
    var factor: Double { switch self { case .none: 1; case .femto: 1e-15; case .pico: 1e-12; case .nano: 1e-9; case .micro: 1e-6; case .milli: 1e-3; case .centi: 1e-2; case .deci: 1e-1; case .deca: 10; case .hecto: 100; case .kilo: 1000; case .mega: 1e6; case .giga: 1e9; case .tera: 1e12 } }
}

public final class HKUnit: NSObject, NSCopying, @unchecked Sendable {
    public let unitString: String
    let powers: [String: Int], factor: Double, offset: Double
    init(_ name: String, _ powers: [String: Int], _ factor: Double, offset: Double = 0) {
        unitString = name
        self.powers = powers.filter { $0.value != 0 }
        self.factor = factor
        self.offset = offset
    }
    public convenience init(from string: String) {
        let unit = Self.parse(string)
        self.init(string, unit.powers, unit.factor, offset: unit.offset)
    }
    public func copy(with zone: NSZone? = nil) -> Any { self }
    public func isNull() -> Bool { powers.isEmpty && factor == 1 }
    public override func isEqual(_ object: Any?) -> Bool { (object as? HKUnit).map { $0.powers == powers && $0.factor == factor && $0.offset == offset } ?? false }
    public override var hash: Int { powers.hashValue ^ factor.hashValue }
    public override var description: String { unitString }

    // MARK: Made from others
    public func unitMultiplied(by unit: HKUnit) -> HKUnit { HKUnit("\(unitString)*\(unit.unitString)", powers.merging(unit.powers, uniquingKeysWith: +), factor * unit.factor) }
    public func unitDivided(by unit: HKUnit) -> HKUnit {
        let under = unit.unitString.contains { "*/".contains($0) } ? "(\(unit.unitString))" : unit.unitString
        return HKUnit("\(unitString)/\(under)", powers.merging(unit.powers.mapValues { -$0 }, uniquingKeysWith: +), factor / unit.factor)
    }
    public func unitRaised(toPower power: Int) -> HKUnit { HKUnit("\(unitString)^\(power)", powers.mapValues { $0 * power }, pow(factor, Double(power))) }
    public func reciprocal() -> HKUnit { HKUnit("1/\(unitString)", powers.mapValues { -$0 }, 1 / factor) }

    // MARK: By name
    private static let prefixed: [String: (String, Double)] = ["g": ("mass", 1), "m": ("length", 1), "L": ("volume", 1), "l": ("volume", 1), "Pa": ("pressure", 1), "s": ("time", 1), "J": ("energy", 1), "S": ("conductance", 1), "mol": ("substance", 1), "V": ("voltage", 1), "W": ("power", 1), "Hz": ("frequency", 1), "rad": ("angle", 1), "lx": ("illuminance", 1), "cal": ("energy", 4.184)]
    private static let whole: [String: (String, Double)] = ["oz": ("mass", 28.349523125), "lb": ("mass", 453.59237), "st": ("mass", 6350.29318), "in": ("length", 0.0254), "ft": ("length", 0.3048), "yd": ("length", 0.9144), "mi": ("length", 1609.344), "min": ("time", 60), "hr": ("time", 3600), "d": ("time", 86400), "mmHg": ("pressure", 133.322387415), "cmAq": ("pressure", 98.0665), "atm": ("pressure", 101325), "inHg": ("pressure", 3386.38866667), "dBASPL": ("loudness", 1), "dBHL": ("hearing", 1), "Cal": ("energy", 4184), "kcal": ("energy", 4184), "IU": ("international", 1), "fl_oz_us": ("volume", 0.0295735295625), "fl_oz_imp": ("volume", 0.0284130625), "pt_us": ("volume", 0.473176473), "pt_imp": ("volume", 0.56826125), "cup_us": ("volume", 0.2365882365), "cup_imp": ("volume", 0.284130625), "deg": ("angle", .pi / 180), "D": ("optics", 1), "appleEffortScore": ("effort", 1)]
    private static func named(_ name: String) -> HKUnit {
        switch name {
        case "count", "1", "": return HKUnit(name, [:], 1)
        case "%": return HKUnit(name, [:], 1)
        case "degC": return HKUnit(name, ["temperature": 1], 1, offset: 273.15)
        case "degF": return HKUnit(name, ["temperature": 1], 5.0 / 9, offset: 459.67 * 5 / 9)
        case "K": return HKUnit(name, ["temperature": 1], 1)
        default: break
        }
        if let (kind, factor) = whole[name] ?? prefixed[name] { return HKUnit(name, [kind: 1], factor) }
        // "mol<180.1558800000541>": moles of what weighs so much, a mass.
        if let open = name.firstIndex(of: "<"), name.hasSuffix(">"), let grams = Double(name[name.index(after: open)...].dropLast()) {
            let unit = named(String(name[..<open]))
            return HKUnit(name, ["mass": 1], unit.factor * grams)
        }
        for prefix in [HKMetricPrefix.micro, .deca, .femto, .pico, .nano, .milli, .centi, .deci, .hecto, .kilo, .mega, .giga, .tera] where name.hasPrefix(prefix.symbol) {
            if let (kind, factor) = prefixed[String(name.dropFirst(prefix.symbol.count))] { return HKUnit(name, [kind: 1], prefix.factor * factor) }
        }
        preconditionFailure("Unable to parse unit string: \(name)")
    }
    private static func parse(_ string: String) -> HKUnit {
        var rest = Substring(string.filter { !$0.isWhitespace }.replacingOccurrences(of: "·", with: "*"))
        func factor() -> HKUnit {
            let unit: HKUnit
            if rest.first == "(" {
                rest.removeFirst()
                unit = product()
                if rest.first == ")" { rest.removeFirst() }
            } else {
                let name = rest.prefix { !"*/()^".contains($0) }
                rest.removeFirst(name.count)
                unit = named(String(name))
            }
            guard rest.first == "^" else { return unit }
            rest.removeFirst()
            let power = rest.prefix { "-0123456789".contains($0) }
            rest.removeFirst(power.count)
            return unit.unitRaised(toPower: Int(power) ?? 1)
        }
        func product() -> HKUnit {
            var unit = factor()
            while let sign = rest.first, "*/".contains(sign) {
                rest.removeFirst()
                unit = sign == "*" ? unit.unitMultiplied(by: factor()) : unit.unitDivided(by: factor())
            }
            return unit
        }
        return product()
    }
    private static func with(_ prefix: HKMetricPrefix, _ name: String) -> HKUnit { named(prefix.symbol + name) }

    public class func gramUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "g") }
    public class func gram() -> HKUnit { named("g") }
    public class func ounce() -> HKUnit { named("oz") }
    public class func pound() -> HKUnit { named("lb") }
    public class func stone() -> HKUnit { named("st") }
    public class func moleUnit(with prefix: HKMetricPrefix, molarMass gramsPerMole: Double) -> HKUnit { named("\(prefix.symbol)mol<\(gramsPerMole)>") }
    public class func moleUnit(withMolarMass gramsPerMole: Double) -> HKUnit { named("mol<\(gramsPerMole)>") }
    public class func meterUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "m") }
    public class func meter() -> HKUnit { named("m") }
    public class func inch() -> HKUnit { named("in") }
    public class func foot() -> HKUnit { named("ft") }
    public class func yard() -> HKUnit { named("yd") }
    public class func mile() -> HKUnit { named("mi") }
    public class func literUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "L") }
    public class func liter() -> HKUnit { named("L") }
    public class func fluidOunceUS() -> HKUnit { named("fl_oz_us") }
    public class func fluidOunceImperial() -> HKUnit { named("fl_oz_imp") }
    public class func pintUS() -> HKUnit { named("pt_us") }
    public class func pintImperial() -> HKUnit { named("pt_imp") }
    public class func cupUS() -> HKUnit { named("cup_us") }
    public class func cupImperial() -> HKUnit { named("cup_imp") }
    public class func pascalUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "Pa") }
    public class func pascal() -> HKUnit { named("Pa") }
    public class func millimeterOfMercury() -> HKUnit { named("mmHg") }
    public class func inchesOfMercury() -> HKUnit { named("inHg") }
    public class func centimeterOfWater() -> HKUnit { named("cmAq") }
    public class func atmosphere() -> HKUnit { named("atm") }
    public class func decibelAWeightedSoundPressureLevel() -> HKUnit { named("dBASPL") }
    public class func decibelHearingLevel() -> HKUnit { named("dBHL") }
    public class func secondUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "s") }
    public class func second() -> HKUnit { named("s") }
    public class func minute() -> HKUnit { named("min") }
    public class func hour() -> HKUnit { named("hr") }
    public class func day() -> HKUnit { named("d") }
    public class func jouleUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "J") }
    public class func joule() -> HKUnit { named("J") }
    public class func kilocalorie() -> HKUnit { named("kcal") }
    public class func smallCalorie() -> HKUnit { named("cal") }
    public class func largeCalorie() -> HKUnit { named("Cal") }
    public class func degreeCelsius() -> HKUnit { named("degC") }
    public class func degreeFahrenheit() -> HKUnit { named("degF") }
    public class func kelvin() -> HKUnit { named("K") }
    public class func siemenUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "S") }
    public class func siemen() -> HKUnit { named("S") }
    public class func internationalUnit() -> HKUnit { named("IU") }
    public class func count() -> HKUnit { named("count") }
    public class func percent() -> HKUnit { named("%") }
    public class func voltUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "V") }
    public class func volt() -> HKUnit { named("V") }
    public class func wattUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "W") }
    public class func watt() -> HKUnit { named("W") }
    public class func hertzUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "Hz") }
    public class func hertz() -> HKUnit { named("Hz") }
    public class func radianAngleUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "rad") }
    public class func radianAngle() -> HKUnit { named("rad") }
    public class func degreeAngle() -> HKUnit { named("deg") }
    public class func luxUnit(with prefix: HKMetricPrefix) -> HKUnit { with(prefix, "lx") }
    public class func lux() -> HKUnit { named("lx") }
    public class func diopter() -> HKUnit { named("D") }
    public class func appleEffortScore() -> HKUnit { named("appleEffortScore") }
}
/// Glucose's, for a blood sugar in moles.
public let HKUnitMolarMassBloodGlucose: Double = 180.15588000005408

public final class HKQuantity: NSObject, NSCopying, @unchecked Sendable {
    let unit: HKUnit, value: Double
    public init(unit: HKUnit, doubleValue value: Double) { self.unit = unit; self.value = value }
    public func copy(with zone: NSZone? = nil) -> Any { self }
    public func `is`(compatibleWith unit: HKUnit) -> Bool { unit.powers == self.unit.powers }
    public func doubleValue(for unit: HKUnit) -> Double {
        precondition(`is`(compatibleWith: unit), "HKQuantity: \(self.unit.unitString) is not \(unit.unitString)")
        return (base - unit.offset) / unit.factor
    }
    private var base: Double { value * unit.factor + unit.offset }
    public func compare(_ quantity: HKQuantity) -> ComparisonResult { base == quantity.base ? .orderedSame : base < quantity.base ? .orderedAscending : .orderedDescending }
    public override func isEqual(_ object: Any?) -> Bool { (object as? HKQuantity).map { $0.unit.powers == unit.powers && $0.base == base } ?? false }
    public override var hash: Int { base.hashValue }
    public override var description: String { "\(value) \(unit.unitString)" }
}
