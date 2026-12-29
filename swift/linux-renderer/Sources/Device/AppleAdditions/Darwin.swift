// The names of Darwin's C library and of Core Foundation apps use, and Linux has not. What only a Mach kernel
// says is not answered (KERN_FAILURE).
public import CoreFoundation
#if canImport(Dispatch)
public import Dispatch
#endif
public import Foundation
#if canImport(FoundationNetworking)
public import FoundationNetworking
#endif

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
    public static let contentTypeKey = URLResourceKey(rawValue: "NSURLContentTypeKey")
    public static let volumeAvailableCapacityForImportantUsageKey = URLResourceKey(rawValue: "NSURLVolumeAvailableCapacityForImportantUsageKey")
    public static let volumeAvailableCapacityForOpportunisticUsageKey = URLResourceKey(rawValue: "NSURLVolumeAvailableCapacityForOpportunisticUsageKey")
}
extension URLResourceValues {
    public var volumeAvailableCapacityForImportantUsage: Int64? { nil }
    public var volumeAvailableCapacityForOpportunisticUsage: Int64? { nil }
}

extension NSDate { public class var now: Date { Date() } }
extension URLSessionConfiguration {
    /// Nothing goes on once the app is closed here: a session of the background's is one of the foreground's.
    public class func motuBackground(withIdentifier identifier: String) -> URLSessionConfiguration { .default }
}
/// A queue is one of its own, in order, unless it is made concurrent: iOS 17 gives those a class.
public typealias DispatchSerialQueue = DispatchQueue

#if !os(WASI)
public func getrusage(_ who: __rusage_who, _ usage: UnsafeMutablePointer<rusage>!) -> Int32 { getrusage(__rusage_who_t(who.rawValue), usage) }
#endif
/// The images dyld loaded: ELF has no Mach-O header to hand out.
public func _dyld_image_count() -> UInt32 { 0 }
public func _dyld_get_image_name(_ index: UInt32) -> UnsafePointer<CChar>! { nil }
public func _dyld_get_image_header(_ index: UInt32) -> UnsafePointer<mach_header>! { nil }

/// Key-value coding, of what no class here keeps by name: nothing is found, and what is set is dropped. A class with
/// values of its own (a managed object, a record) answers itself.
public protocol KeyValueCoding {}
extension NSObject: KeyValueCoding {}
extension KeyValueCoding {
    public func value(forKey key: String) -> Any? { nil }
    public func setValue(_ value: Any?, forKey key: String) {}
    public func value(forKeyPath keyPath: String) -> Any? { nil }
    public func setValue(_ value: Any?, forKeyPath keyPath: String) { setValue(value, forKey: keyPath) }
}
extension URLSessionConfiguration {
    /// Of a background session, which there is none of.
    public var sessionSendsLaunchEvents: Bool { get { false } set {} }
    public var isDiscretionary: Bool { get { false } set {} }
}

/// Later than every version an app compares it with; not iOS 18.5's own number.
public let NSFoundationVersionNumber = 3502.0
public let NSFoundationVersionNumber_iOS_8_0 = 1140.11, NSFoundationVersionNumber_iOS_9_0 = 1240.1

public func CFErrorGetDomain(_ error: NSError) -> String { error.domain }
public func CFErrorGetCode(_ error: NSError) -> Int { error.code }
public func CFErrorCopyUserInfo(_ error: NSError) -> [String: Any] { error.userInfo }
public func CFErrorCopyDescription(_ error: NSError) -> String { error.localizedDescription }

#if !os(WASI)
/// execinfo.h's, which Glibc's module leaves out: the C library has them.
@_silgen_name("backtrace")
public func backtrace(_ frames: UnsafeMutablePointer<UnsafeMutableRawPointer?>!, _ size: Int32) -> Int32
@_silgen_name("backtrace_symbols_fd")
public func backtrace_symbols_fd(_ frames: UnsafePointer<UnsafeMutableRawPointer?>!, _ size: Int32, _ fd: Int32)
#endif

// Apple's file of a program, by its header's names: no program here is one, so none is read (no image is listed above).
public func _dyld_get_image_vmaddr_slide(_ index: UInt32) -> Int { 0 }
public struct mach_header { public var magic: UInt32 = 0, cputype: Int32 = 0, cpusubtype: Int32 = 0, filetype: UInt32 = 0, ncmds: UInt32 = 0, sizeofcmds: UInt32 = 0, flags: UInt32 = 0; public init() {} }
public struct mach_header_64 { public var magic: UInt32 = 0, cputype: Int32 = 0, cpusubtype: Int32 = 0, filetype: UInt32 = 0, ncmds: UInt32 = 0, sizeofcmds: UInt32 = 0, flags: UInt32 = 0, reserved: UInt32 = 0; public init() {} }
public struct load_command { public var cmd: UInt32 = 0, cmdsize: UInt32 = 0; public init() {} }
public struct segment_command_64 { public var cmd: UInt32 = 0, cmdsize: UInt32 = 0, vmaddr: UInt64 = 0, vmsize: UInt64 = 0, fileoff: UInt64 = 0, filesize: UInt64 = 0, maxprot: Int32 = 0, initprot: Int32 = 0, nsects: UInt32 = 0, flags: UInt32 = 0; public init() {} }
public let LC_SEGMENT_64: UInt32 = 0x19, LC_SEGMENT: UInt32 = 0x1, LC_UUID: UInt32 = 0x1b, MH_MAGIC_64: UInt32 = 0xfeedfacf
