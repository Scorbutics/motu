// HealthKit's stub, beyond its empty values: a device without a health store (as an iPad before iPadOS 17).
// isHealthDataAvailable() is false, and what an app asks of the store anyway is told so, off the main thread. A type
// is known by its identifier. Units and quantities are real (Quantities.swift).
import AppleAdditions
import AppleStubs
import Foundation

enum Behaviour {
    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "HealthKit.HKHealthStore.isHealthDataAvailable()": return false
        case "HealthKit.HKObjectType.quantityType(forIdentifier:)": return Arguments.get(arguments, 0, HKQuantityTypeIdentifier.self).map(HKQuantityType.init(_:))
        case "HealthKit.HKObjectType.categoryType(forIdentifier:)": return Arguments.get(arguments, 0, HKCategoryTypeIdentifier.self).map(HKCategoryType.init(_:))
        case "HealthKit.HKObjectType.characteristicType(forIdentifier:)": return Arguments.get(arguments, 0, HKCharacteristicTypeIdentifier.self).map(HKCharacteristicType.init(_:))
        case "HealthKit.HKObjectType.correlationType(forIdentifier:)": return Arguments.get(arguments, 0, HKCorrelationTypeIdentifier.self).map(HKCorrelationType.init(_:))
        case "HealthKit.HKObjectType.workoutType()": return named(HKWorkoutType(), "HKWorkoutTypeIdentifier")
        case "HealthKit.HKObject.uuid": return UUID()
        case "HealthKit.HKError.errorDomain", "HealthKit.HKErrorDomain": return "com.apple.healthkit"
        default: break
        }
        // An identifier says its own name: `stepCount` is HKQuantityTypeIdentifierStepCount.
        let parts = symbol.split(separator: ".")
        guard parts.count == 3, parts[1].hasSuffix("Identifier"), let first = parts[2].first else { return nil }
        let raw = parts[1] + first.uppercased() + parts[2].dropFirst()
        switch parts[1] {
        case "HKQuantityTypeIdentifier": return HKQuantityTypeIdentifier(rawValue: String(raw))
        case "HKCategoryTypeIdentifier": return HKCategoryTypeIdentifier(rawValue: String(raw))
        case "HKCharacteristicTypeIdentifier": return HKCharacteristicTypeIdentifier(rawValue: String(raw))
        case "HKCorrelationTypeIdentifier": return HKCorrelationTypeIdentifier(rawValue: String(raw))
        default: return nil
        }
    }

    static func named<T: HKObjectType>(_ type: T, _ identifier: String) -> T {
        type._stubValues.set("HKObjectType.identifier", identifier)
        return type
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        switch symbol {
        case "HealthKit.HKQuantityType.init(_:)": if let type = Arguments.get(arguments, 0, HKQuantityType.self), let id = Arguments.get(arguments, 1, HKQuantityTypeIdentifier.self) { _ = named(type, id.rawValue) }
        case "HealthKit.HKCategoryType.init(_:)": if let type = Arguments.get(arguments, 0, HKCategoryType.self), let id = Arguments.get(arguments, 1, HKCategoryTypeIdentifier.self) { _ = named(type, id.rawValue) }
        case "HealthKit.HKCharacteristicType.init(_:)": if let type = Arguments.get(arguments, 0, HKCharacteristicType.self), let id = Arguments.get(arguments, 1, HKCharacteristicTypeIdentifier.self) { _ = named(type, id.rawValue) }
        case "HealthKit.HKCorrelationType.init(_:)": if let type = Arguments.get(arguments, 0, HKCorrelationType.self), let id = Arguments.get(arguments, 1, HKCorrelationTypeIdentifier.self) { _ = named(type, id.rawValue) }
        default:
            guard symbol.hasPrefix("HealthKit.HKHealthStore."), let completion = arguments.last as? @Sendable (Bool, (any Error)?) -> Void else { return }
            DispatchQueue.global().async { completion(false, HKError(.errorHealthDataUnavailable)) }
        }
    }
}
