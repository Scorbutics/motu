// libnotify by its names: no notification goes from one process to another here, so none arrives.
//
// Adapted from QuillUI (https://github.com/Lore-Hex/QuillUI), Sources/AppleFrameworkShims/notify, Copyright 2026 QuillUI
// contributors, Apache License 2.0 (../../../THIRD_PARTY_NOTICES.md). Changed: the state a process sets is kept for it to read.
import Dispatch
import Foundation

public let NOTIFY_STATUS_OK: UInt32 = 0, NOTIFY_STATUS_INVALID_TOKEN: UInt32 = 2
public let NOTIFY_TOKEN_INVALID: Int32 = -1
public typealias notify_handler_t = @Sendable (Int32) -> Void

private final class States: @unchecked Sendable { let lock = NSLock(); var last: Int32 = 0; var names: [Int32: String] = [:], values: [String: UInt64] = [:]
    func with<T>(_ body: (States) -> T) -> T { lock.lock(); defer { lock.unlock() }; return body(self) } }
private let states = States()

@discardableResult public func notify_post(_ name: UnsafePointer<CChar>!) -> UInt32 { NOTIFY_STATUS_OK }
@discardableResult public func notify_register_dispatch(_ name: UnsafePointer<CChar>!, _ out_token: UnsafeMutablePointer<Int32>!, _ queue: DispatchQueue!, _ handler: notify_handler_t!) -> UInt32 { notify_register_check(name, out_token) }
@discardableResult public func notify_register_check(_ name: UnsafePointer<CChar>!, _ out_token: UnsafeMutablePointer<Int32>!) -> UInt32 {
    let name = String(cString: name); out_token.pointee = states.with { $0.last += 1; $0.names[$0.last] = name; return $0.last }; return NOTIFY_STATUS_OK
}
@discardableResult public func notify_cancel(_ token: Int32) -> UInt32 { states.with { $0.names.removeValue(forKey: token) } == nil ? NOTIFY_STATUS_INVALID_TOKEN : NOTIFY_STATUS_OK }
@discardableResult public func notify_set_state(_ token: Int32, _ state64: UInt64) -> UInt32 { states.with { s in guard let n = s.names[token] else { return NOTIFY_STATUS_INVALID_TOKEN }; s.values[n] = state64; return NOTIFY_STATUS_OK } }
@discardableResult public func notify_get_state(_ token: Int32, _ state64: UnsafeMutablePointer<UInt64>!) -> UInt32 { states.with { s in guard let n = s.names[token] else { return NOTIFY_STATUS_INVALID_TOKEN }; state64.pointee = s.values[n] ?? 0; return NOTIFY_STATUS_OK } }
public func notify_is_valid_token(_ token: Int32) -> Bool { states.with { $0.names[token] != nil } }
