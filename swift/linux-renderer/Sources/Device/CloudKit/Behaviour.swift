// CloudKit's stub, beyond its empty values: a device nobody is signed in to iCloud on, as a fresh
// Simulator's. `accountStatus` says noAccount; what asks the container or a database for something is
// told, off the main thread, that it is not authenticated. The `async` forms throw it.
import AppleAdditions
import AppleStubs
import Foundation

enum Behaviour {
    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        if symbol == "CloudKit.CKContainer.accountStatus()" { return CKAccountStatus.noAccount }
        // What a container or a database is asked and may fail, does (`Stub.attempt`).
        if symbol.hasSuffix(")"), symbol.hasPrefix("CloudKit.CKDatabase.") || symbol.hasPrefix("CloudKit.CKContainer.") { return CKError(.notAuthenticated) }
        guard symbol.hasPrefix("CloudKit.CKError.") else { return nil }
        if symbol.hasSuffix(".errorDomain") { return "CKErrorDomain" }
        return codes[String(symbol.dropFirst("CloudKit.CKError.".count))]
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        guard symbol.hasSuffix("completionHandler:)"), let completion = arguments.last else { return }
        if let status = completion as? @Sendable (CKAccountStatus, (any Error)?) -> Void {
            DispatchQueue.global().async { status(.noAccount, nil) }
        } else if let refuse = refusal(completion) {
            DispatchQueue.global().async(execute: refuse)
        }
    }

    private static let codes = Dictionary(uniqueKeysWithValues: (1...64).compactMap(CKError.Code.init(rawValue:)).map { ("\($0)", $0) })

    /// The completion handler, told there is no account.
    private static func refusal(_ completion: Any) -> (@Sendable () -> Void)? {
        let error = CKError(.notAuthenticated)
        if let c = completion as? @Sendable (CKRecord.ID?, (any Error)?) -> Void { return { c(nil, error) } }
        if let c = completion as? @Sendable (CKRecord?, (any Error)?) -> Void { return { c(nil, error) } }
        if let c = completion as? @Sendable ([CKRecord]?, (any Error)?) -> Void { return { c(nil, error) } }
        if let c = completion as? @Sendable (CKShare?, (any Error)?) -> Void { return { c(nil, error) } }
        if let c = completion as? @Sendable (CKRecordZone?, (any Error)?) -> Void { return { c(nil, error) } }
        if let c = completion as? @Sendable (CKRecordZone.ID?, (any Error)?) -> Void { return { c(nil, error) } }
        if let c = completion as? @Sendable (CKSubscription?, (any Error)?) -> Void { return { c(nil, error) } }
        if let c = completion as? @Sendable ([CKSubscription]?, (any Error)?) -> Void { return { c(nil, error) } }
        if let c = completion as? @Sendable (String?, (any Error)?) -> Void { return { c(nil, error) } }
        if let c = completion as? @Sendable (Result<[CKRecord.ID: Result<CKRecord, any Error>], any Error>) -> Void { return { c(.failure(error)) } }
        if let c = completion as? @Sendable (Result<[CKRecordZone.ID: Result<CKRecordZone, any Error>], any Error>) -> Void { return { c(.failure(error)) } }
        if let c = completion as? @Sendable (Result<[CKSubscription.ID: Result<CKSubscription, any Error>], any Error>) -> Void { return { c(.failure(error)) } }
        if let c = completion as? @Sendable (Result<[CKShare.Metadata: Result<CKShare, any Error>], any Error>) -> Void { return { c(.failure(error)) } }
        return nil
    }
}

extension CKContainer {
    /// The app's own container: one object.
    public class func `default`() -> CKContainer {
        if let container = Stub.statics.stored("CKContainer.default") as? CKContainer { return container }
        let container = CKContainer()
        Stub.statics.set("CKContainer.default", container)
        return container
    }
}
