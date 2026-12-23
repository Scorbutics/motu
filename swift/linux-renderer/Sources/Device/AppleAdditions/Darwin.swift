// The names of Darwin's C library and of Core Foundation apps use, and Linux has not. What only a Mach kernel
// says is not answered (KERN_FAILURE).
import CoreFoundation
import Foundation

public typealias natural_t = UInt32
public typealias integer_t = Int32
public typealias kern_return_t = Int32
public typealias mach_port_t = UInt32
public typealias task_flavor_t = UInt32
public typealias mach_msg_type_number_t = UInt32
public typealias mach_vm_size_t = UInt64
public let KERN_SUCCESS: kern_return_t = 0, KERN_FAILURE: kern_return_t = 5
public let TASK_VM_INFO: Int32 = 22, MACH_TASK_BASIC_INFO: Int32 = 20
public let mach_task_self_: mach_port_t = 0

public struct task_vm_info_data_t: Sendable {
    public var virtual_size: mach_vm_size_t = 0, resident_size: mach_vm_size_t = 0, phys_footprint: mach_vm_size_t = 0, limit_bytes_remaining: UInt64 = 0
    public init() {}
}
public struct mach_task_basic_info: Sendable {
    public var virtual_size: mach_vm_size_t = 0, resident_size: mach_vm_size_t = 0, resident_size_max: mach_vm_size_t = 0
    public init() {}
}
public func task_info(_ task: mach_port_t, _ flavor: task_flavor_t, _ info: UnsafeMutablePointer<integer_t>?, _ count: UnsafeMutablePointer<mach_msg_type_number_t>?) -> kern_return_t { KERN_FAILURE }

public func clock_gettime_nsec_np(_ clock: clockid_t) -> UInt64 {
    var time = timespec()
    clock_gettime(clock, &time)
    return UInt64(time.tv_sec) * 1_000_000_000 + UInt64(time.tv_nsec)
}

extension CFRunLoopMode {
    public static var commonModes: CFRunLoopMode { kCFRunLoopCommonModes }
    public static var defaultMode: CFRunLoopMode { kCFRunLoopDefaultMode }
    public var rawValue: String { runLoopModeName(self) }
}
public func runLoopModeName(_ mode: CFRunLoopMode) -> String { mode === kCFRunLoopCommonModes ? "kCFRunLoopCommonModes" : "kCFRunLoopDefaultMode" }

public let NSMultipleUnderlyingErrorsKey = "NSMultipleUnderlyingErrorsKey"

extension URLResourceKey {
    public static let volumeAvailableCapacityForImportantUsageKey = URLResourceKey(rawValue: "NSURLVolumeAvailableCapacityForImportantUsageKey")
    public static let volumeAvailableCapacityForOpportunisticUsageKey = URLResourceKey(rawValue: "NSURLVolumeAvailableCapacityForOpportunisticUsageKey")
}
extension URLResourceValues {
    public var volumeAvailableCapacityForImportantUsage: Int64? { nil }
    public var volumeAvailableCapacityForOpportunisticUsage: Int64? { nil }
}
