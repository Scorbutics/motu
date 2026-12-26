// MeasurementFormatter, which Linux's Foundation marks unavailable, from its documentation: a number by its own
// formatter and its unit's symbol. Two parts are plainer than iOS's: `.long` writes the symbol, no name in words, and
// a unit is converted to the locale's only between metric and US lengths, masses, temperatures and speeds.
public import Foundation

open class MeasurementFormatter: Formatter, @unchecked Sendable {
    public struct UnitOptions: OptionSet, Sendable {
        public let rawValue: UInt
        public init(rawValue: UInt) { self.rawValue = rawValue }
        public static let providedUnit = UnitOptions(rawValue: 1), naturalScale = UnitOptions(rawValue: 2), temperatureWithoutUnit = UnitOptions(rawValue: 4)
    }
    open var unitOptions: UnitOptions = []
    open var unitStyle: Formatter.UnitStyle = .medium
    open var locale: Locale! = .current { didSet { numberFormatter.locale = locale } }
    open var numberFormatter: NumberFormatter! = { let f = NumberFormatter(); f.numberStyle = .decimal; return f }()

    public override init() { super.init() }
    public required init?(coder: NSCoder) { super.init(coder: coder) }

    open func string<UnitType: Unit>(from measurement: Measurement<UnitType>) -> String { string(measurement.value, measurement.unit) }
    open func string(from measurement: Measurement<Unit>) -> String { string(measurement.value, measurement.unit) }
    open func string(from unit: Unit) -> String { unit.symbol }
    open override func string(for obj: Any?) -> String? {
        if let m = obj as? Measurement<Unit> { return string(from: m) }
        return (obj as? Unit)?.symbol
    }

    private func string(_ value: Double, _ unit: Unit) -> String {
        var value = value, unit = unit
        if !unitOptions.contains(.providedUnit), let dimension = unit as? Dimension {
            let base = dimension.converter.baseUnitValue(fromValue: value)
            if let to = unitOptions.contains(.naturalScale) ? Self.natural(base, dimension) : local(dimension) { value = to.converter.value(fromBaseUnitValue: base); unit = to }
        }
        let number = numberFormatter.string(from: NSNumber(value: value)) ?? "\(value)"
        if unit is UnitTemperature { return number + (unitOptions.contains(.temperatureWithoutUnit) ? "°" : unitStyle == .short ? "°" : unit.symbol) }
        return number + (unitStyle == .short ? "" : " ") + unit.symbol
    }

    private func local(_ unit: Dimension) -> Dimension? {
        let us = locale.measurementSystem == .us
        switch unit {
        case is UnitTemperature: return us ? UnitTemperature.fahrenheit : UnitTemperature.celsius
        case is UnitSpeed: return us ? UnitSpeed.milesPerHour : UnitSpeed.kilometersPerHour
        case is UnitLength where us && (unit == UnitLength.meters || unit == UnitLength.kilometers): return unit == UnitLength.meters ? UnitLength.feet : UnitLength.miles
        case is UnitLength where !us && (unit == UnitLength.feet || unit == UnitLength.miles): return unit == UnitLength.feet ? UnitLength.meters : UnitLength.kilometers
        case is UnitMass where us && unit == UnitMass.kilograms: return UnitMass.pounds
        case is UnitMass where !us && unit == UnitMass.pounds: return UnitMass.kilograms
        default: return nil
        }
    }
    /// The largest of its kind's units that leaves at least one of it.
    private static func natural(_ base: Double, _ unit: Dimension) -> Dimension? {
        let scale: [Dimension]
        switch unit {
        case is UnitElectricResistance: scale = [UnitElectricResistance.microohms, UnitElectricResistance.milliohms, UnitElectricResistance.ohms, UnitElectricResistance.kiloohms, UnitElectricResistance.megaohms]
        case is UnitLength: scale = [UnitLength.millimeters, UnitLength.centimeters, UnitLength.meters, UnitLength.kilometers]
        case is UnitMass: scale = [UnitMass.milligrams, UnitMass.grams, UnitMass.kilograms]
        case is UnitDuration: scale = [UnitDuration.seconds, UnitDuration.minutes, UnitDuration.hours]
        case is UnitEnergy: scale = [UnitEnergy.joules, UnitEnergy.kilojoules]
        case is UnitFrequency: scale = [UnitFrequency.hertz, UnitFrequency.kilohertz, UnitFrequency.megahertz, UnitFrequency.gigahertz]
        case is UnitPower: scale = [UnitPower.milliwatts, UnitPower.watts, UnitPower.kilowatts, UnitPower.megawatts]
        default: return nil
        }
        return scale.last { abs($0.converter.value(fromBaseUnitValue: base)) >= 1 } ?? scale.first
    }
}
