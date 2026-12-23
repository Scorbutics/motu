// HealthKit on a device without a health store (as on an iPad before iPadOS 17): isHealthDataAvailable() is
// false, and what an app asks of the store anyway fails, saying so. Declared from Apple's documentation.
import Foundation

public struct HKError: Error, Sendable {
    public enum Code: Int, Sendable { case unknownError = 0, errorHealthDataUnavailable = 1, errorHealthDataRestricted, errorInvalidArgument, errorAuthorizationDenied, errorAuthorizationNotDetermined }
    public let code: Code
    public init(_ code: Code) { self.code = code }
}
public enum HKAuthorizationStatus: Int, Sendable { case notDetermined = 0, sharingDenied, sharingAuthorized }

public struct HKQuantityTypeIdentifier: RawRepresentable, Hashable, Sendable {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    private init(_ name: String) { rawValue = "HKQuantityTypeIdentifier" + name }
    public static let stepCount = Self("StepCount"), distanceWalkingRunning = Self("DistanceWalkingRunning"), distanceCycling = Self("DistanceCycling"), distanceSwimming = Self("DistanceSwimming"), activeEnergyBurned = Self("ActiveEnergyBurned"), basalEnergyBurned = Self("BasalEnergyBurned"), flightsClimbed = Self("FlightsClimbed"), heartRate = Self("HeartRate"), restingHeartRate = Self("RestingHeartRate"), bodyMass = Self("BodyMass"), height = Self("Height"), bodyFatPercentage = Self("BodyFatPercentage"), dietaryWater = Self("DietaryWater"), dietaryEnergyConsumed = Self("DietaryEnergyConsumed"), dietaryCaffeine = Self("DietaryCaffeine"), appleExerciseTime = Self("AppleExerciseTime")
}
public struct HKCategoryTypeIdentifier: RawRepresentable, Hashable, Sendable {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    public static let sleepAnalysis = Self(rawValue: "HKCategoryTypeIdentifierSleepAnalysis"), mindfulSession = Self(rawValue: "HKCategoryTypeIdentifierMindfulSession"), appleStandHour = Self(rawValue: "HKCategoryTypeIdentifierAppleStandHour")
}

open class HKObjectType: NSObject, @unchecked Sendable {
    public let identifier: String
    init(_ identifier: String) { self.identifier = identifier }
    public class func quantityType(forIdentifier identifier: HKQuantityTypeIdentifier) -> HKQuantityType? { HKQuantityType(identifier) }
    public class func categoryType(forIdentifier identifier: HKCategoryTypeIdentifier) -> HKCategoryType? { HKCategoryType(identifier) }
    public class func workoutType() -> HKWorkoutType { HKWorkoutType("HKWorkoutTypeIdentifier") }
    open override func isEqual(_ object: Any?) -> Bool { (object as? HKObjectType)?.identifier == identifier }
    open override var hash: Int { identifier.hashValue }
}
open class HKSampleType: HKObjectType, @unchecked Sendable {}
public final class HKQuantityType: HKSampleType, @unchecked Sendable { public convenience init(_ identifier: HKQuantityTypeIdentifier) { self.init(identifier.rawValue) } }
public final class HKCategoryType: HKSampleType, @unchecked Sendable { public convenience init(_ identifier: HKCategoryTypeIdentifier) { self.init(identifier.rawValue) } }
public final class HKWorkoutType: HKSampleType, @unchecked Sendable {}

/// A unit by its name, and how much of its dimension's base unit it is.
public final class HKUnit: NSObject, @unchecked Sendable {
    public let unitString: String
    let dimension: String, factor: Double
    init(_ name: String, _ dimension: String, _ factor: Double) { unitString = name; self.dimension = dimension; self.factor = factor }
    public class func meter() -> HKUnit { HKUnit("m", "length", 1) }
    public class func mile() -> HKUnit { HKUnit("mi", "length", 1609.344) }
    public class func foot() -> HKUnit { HKUnit("ft", "length", 0.3048) }
    public class func inch() -> HKUnit { HKUnit("in", "length", 0.0254) }
    public class func gram() -> HKUnit { HKUnit("g", "mass", 1) }
    public class func pound() -> HKUnit { HKUnit("lb", "mass", 453.59237) }
    public class func liter() -> HKUnit { HKUnit("L", "volume", 1) }
    public class func second() -> HKUnit { HKUnit("s", "time", 1) }
    public class func minute() -> HKUnit { HKUnit("min", "time", 60) }
    public class func hour() -> HKUnit { HKUnit("hr", "time", 3600) }
    public class func joule() -> HKUnit { HKUnit("J", "energy", 1) }
    public class func kilocalorie() -> HKUnit { HKUnit("kcal", "energy", 4184) }
    public class func count() -> HKUnit { HKUnit("count", "count", 1) }
    public class func percent() -> HKUnit { HKUnit("%", "count", 1) }
}
public final class HKQuantity: NSObject, @unchecked Sendable {
    let unit: HKUnit, value: Double
    public init(unit: HKUnit, doubleValue value: Double) { self.unit = unit; self.value = value }
    public func `is`(compatibleWith unit: HKUnit) -> Bool { unit.dimension == self.unit.dimension }
    public func doubleValue(for unit: HKUnit) -> Double { precondition(`is`(compatibleWith: unit), "HKQuantity: \(self.unit.unitString) is not \(unit.unitString)"); return value * self.unit.factor / unit.factor }
}
open class HKObject: NSObject, @unchecked Sendable { public let uuid = UUID(); public internal(set) var metadata: [String: Any]? }
open class HKSample: HKObject, @unchecked Sendable {
    public let sampleType: HKSampleType, startDate: Date, endDate: Date
    init(_ type: HKSampleType, _ start: Date, _ end: Date) { sampleType = type; startDate = start; endDate = end }
}
public final class HKQuantitySample: HKSample, @unchecked Sendable {
    public let quantity: HKQuantity
    public var quantityType: HKQuantityType { sampleType as! HKQuantityType }
    public init(type quantityType: HKQuantityType, quantity: HKQuantity, start startDate: Date, end endDate: Date) { self.quantity = quantity; super.init(quantityType, startDate, endDate) }
    public convenience init(type quantityType: HKQuantityType, quantity: HKQuantity, start startDate: Date, end endDate: Date, metadata: [String: Any]?) { self.init(type: quantityType, quantity: quantity, start: startDate, end: endDate); self.metadata = metadata }
}

open class HKQuery: NSObject, @unchecked Sendable {}
public final class HKHealthStore: NSObject, @unchecked Sendable {
    public override init() {}
    public class func isHealthDataAvailable() -> Bool { false }
    private var absent: any Error { HKError(.errorHealthDataUnavailable) }
    public func authorizationStatus(for type: HKObjectType) -> HKAuthorizationStatus { .notDetermined }
    public func requestAuthorization(toShare typesToShare: Set<HKSampleType>?, read typesToRead: Set<HKObjectType>?, completion: @escaping @Sendable (Bool, (any Error)?) -> Void) { completion(false, absent) }
    public func requestAuthorization(toShare typesToShare: Set<HKSampleType>, read typesToRead: Set<HKObjectType>) async throws { throw absent }
    public func save(_ object: HKObject, withCompletion completion: @escaping @Sendable (Bool, (any Error)?) -> Void) { completion(false, absent) }
    public func save(_ objects: [HKObject], withCompletion completion: @escaping @Sendable (Bool, (any Error)?) -> Void) { completion(false, absent) }
    public func save(_ object: HKObject) async throws { throw absent }
    public func delete(_ object: HKObject, withCompletion completion: @escaping @Sendable (Bool, (any Error)?) -> Void) { completion(false, absent) }
    public func execute(_ query: HKQuery) {}
    public func stop(_ query: HKQuery) {}
}
