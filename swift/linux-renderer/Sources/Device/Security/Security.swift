// Security, the part apps write by hand: the keychain's four calls over a store in the process's memory
// (empty at each start, shared with no other app), and the system's random bytes, which are real.
// Access control is kept with an item and never asked for: there is no lock here.
@_exported import AppleAdditions
@_exported import Foundation

public let errSecSuccess: OSStatus = 0
public let errSecUnimplemented: OSStatus = -4
public let errSecParam: OSStatus = -50
public let errSecNotAvailable: OSStatus = -25291
public let errSecAuthFailed: OSStatus = -25293
public let errSecDuplicateItem: OSStatus = -25299
public let errSecItemNotFound: OSStatus = -25300
public let errSecInteractionNotAllowed: OSStatus = -25308
public let errSecDecode: OSStatus = -26275
public let errSecInvalidEncoding: OSStatus = -67853
public let errSecInvalidAccessCredentials: OSStatus = -67717
public let errSecInvalidAccessRequest: OSStatus = -67729
public let errSecInvalidAttributeAccessCredentials: OSStatus = -67799
public let errSecMissingAttributeAccessCredentials: OSStatus = -67800

// The keys' and values' own names: what they are on a device is no matter, an app only passes them back.
public let kSecClass: CFString = "class"
public let kSecClassGenericPassword: CFString = "genp"
public let kSecClassInternetPassword: CFString = "inet"
public let kSecClassKey: CFString = "keys"
public let kSecClassCertificate: CFString = "cert"
public let kSecClassIdentity: CFString = "idnt"
public let kSecAttrAccount: CFString = "acct"
public let kSecAttrService: CFString = "svce"
public let kSecAttrServer: CFString = "srvr"
public let kSecAttrLabel: CFString = "labl"
public let kSecAttrDescription: CFString = "desc"
public let kSecAttrComment: CFString = "icmt"
public let kSecAttrGeneric: CFString = "gena"
public let kSecAttrAccessGroup: CFString = "agrp"
public let kSecAttrSynchronizable: CFString = "sync"
public let kSecAttrSynchronizableAny: CFString = "syna"
public let kSecAttrAccessible: CFString = "pdmn"
public let kSecAttrAccessibleWhenUnlocked: CFString = "ak"
public let kSecAttrAccessibleAfterFirstUnlock: CFString = "ck"
public let kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly: CFString = "akpu"
public let kSecAttrAccessibleWhenUnlockedThisDeviceOnly: CFString = "aku"
public let kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly: CFString = "cku"
public let kSecValueData: CFString = "v_Data"
public let kSecValuePersistentRef: CFString = "v_PersistentRef"
public let kSecReturnData: CFString = "r_Data"
public let kSecReturnAttributes: CFString = "r_Attributes"
public let kSecReturnRef: CFString = "r_Ref"
public let kSecReturnPersistentRef: CFString = "r_PersistentRef"
public let kSecMatchLimit: CFString = "m_Limit"
public let kSecMatchLimitOne: CFString = "m_LimitOne"
public let kSecMatchLimitAll: CFString = "m_LimitAll"
public let kSecUseDataProtectionKeychain: CFString = "nleg"
public let kSecUseAuthenticationContext: CFString = "u_AuthCtx"
public let kSecUseOperationPrompt: CFString = "u_OpPrompt"

private final class Keychain: @unchecked Sendable {
    static let shared = Keychain()
    private let lock = NSLock()
    private var items: [[String: Any]] = []
    /// What makes two items one, by class.
    private static let primary = ["class", "acct", "svce", "srvr", "agrp", "sync"]
    /// What tells a call how to answer, not which item is meant.
    private static let options: Set<String> = ["m_Limit", "r_Data", "r_Attributes", "r_Ref", "r_PersistentRef", "nleg", "u_AuthCtx", "u_OpPrompt", "v_Data"]

    private func fields(_ query: CFDictionary) -> [String: Any] {
        var out: [String: Any] = [:]
        for (key, value) in query { if let key = (key as? NSString).map({ "\($0)" }) ?? (key as? String) { out[key] = value } }
        return out
    }
    private func same(_ a: Any?, _ b: Any?) -> Bool {
        switch (a, b) {
        case (nil, nil): true
        case let (a?, b?): "\(a)" == "\(b)"
        default: false
        }
    }
    private func matches(_ item: [String: Any], _ query: [String: Any]) -> Bool {
        query.allSatisfy { Self.options.contains($0.key) || ($0.key == "sync" && "\($0.value)" == "syna") || same(item[$0.key], $0.value) }
    }
    private func isOn(_ value: Any?) -> Bool { (value as? Bool) ?? (value as? NSNumber)?.boolValue ?? false }

    func add(_ attributes: CFDictionary) -> OSStatus {
        lock.lock(); defer { lock.unlock() }
        var item = fields(attributes).filter { $0.key == "v_Data" || !Self.options.contains($0.key) }
        // An app's own group, where it names none: its team's prefix (none here, so zeros) and its identifier.
        if item["agrp"] == nil { item["agrp"] = "0000000000.\(Bundle.main.bundleIdentifier ?? "app")" }
        guard item["class"] != nil else { return errSecParam }
        if items.contains(where: { old in Self.primary.allSatisfy { same(old[$0], item[$0]) } }) { return errSecDuplicateItem }
        items.append(item)
        return errSecSuccess
    }
    func find(_ query: CFDictionary) -> (OSStatus, CFTypeRef?) {
        lock.lock(); defer { lock.unlock() }
        let query = fields(query)
        let found = items.filter { matches($0, query) }
        guard !found.isEmpty else { return (errSecItemNotFound, nil) }
        let attributes = isOn(query["r_Attributes"]), data = isOn(query["r_Data"])
        guard attributes || data else { return (errSecSuccess, nil) }
        let answers: [AnyObject] = found.map { item in
            if !attributes { return ((item["v_Data"] as? Data) ?? Data()) as NSData }
            return item.filter { data || $0.key != "v_Data" } as NSDictionary
        }
        return (errSecSuccess, "\(query["m_Limit"] ?? "")" == "m_LimitAll" ? answers as NSArray : answers[0])
    }
    func update(_ query: CFDictionary, _ changes: CFDictionary) -> OSStatus {
        lock.lock(); defer { lock.unlock() }
        let query = fields(query), changes = fields(changes)
        let at = items.indices.filter { matches(items[$0], query) }
        for i in at { items[i].merge(changes) { $1 } }
        return at.isEmpty ? errSecItemNotFound : errSecSuccess
    }
    func delete(_ query: CFDictionary) -> OSStatus {
        lock.lock(); defer { lock.unlock() }
        let query = fields(query), before = items.count
        items.removeAll { matches($0, query) }
        return items.count == before ? errSecItemNotFound : errSecSuccess
    }
}

@discardableResult
public func SecItemAdd(_ attributes: CFDictionary, _ result: UnsafeMutablePointer<CFTypeRef?>?) -> OSStatus { Keychain.shared.add(attributes) }

@discardableResult
public func SecItemCopyMatching(_ query: CFDictionary, _ result: UnsafeMutablePointer<CFTypeRef?>?) -> OSStatus {
    let (status, value) = Keychain.shared.find(query)
    if status == errSecSuccess { result?.pointee = value }
    return status
}

@discardableResult
public func SecItemUpdate(_ query: CFDictionary, _ attributesToUpdate: CFDictionary) -> OSStatus { Keychain.shared.update(query, attributesToUpdate) }

@discardableResult
public func SecItemDelete(_ query: CFDictionary) -> OSStatus { Keychain.shared.delete(query) }

public func SecCopyErrorMessageString(_ status: OSStatus, _ reserved: UnsafeMutableRawPointer?) -> CFString? { NSString(string: "OSStatus \(status)") }

public struct SecRandom: Sendable {}
public typealias SecRandomRef = SecRandom
public let kSecRandomDefault: SecRandomRef? = nil

/// Random bytes from the system's generator.
public func SecRandomCopyBytes(_ rnd: SecRandomRef?, _ count: Int, _ bytes: UnsafeMutableRawPointer) -> Int32 {
    var generator = SystemRandomNumberGenerator()
    for i in 0..<count { bytes.storeBytes(of: UInt8.random(in: 0...255, using: &generator), toByteOffset: i, as: UInt8.self) }
    return errSecSuccess
}
