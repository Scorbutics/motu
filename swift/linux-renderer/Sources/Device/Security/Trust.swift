// Certificates and trust, for code that pins them. A connection here is judged by the system that made it, and hands
// no chain to the app: what an app builds itself holds the certificates it was given, and is never judged good.
public import AppleAdditions
public import Foundation

public enum SecTrustResultType: UInt32, Sendable {
    case invalid = 0, proceed = 1, deny = 3, unspecified = 4, recoverableTrustFailure = 5, fatalTrustFailure = 6, otherError = 7
}
public final class SecCertificate: NSObject, @unchecked Sendable {
    fileprivate let data: Data
    fileprivate init(_ data: Data) { self.data = data }
    public override func isEqual(_ object: Any?) -> Bool { (object as? SecCertificate)?.data == data }
    public override var hash: Int { data.hashValue }
}
public final class SecPolicy: NSObject, @unchecked Sendable {}
public final class SecKey: NSObject, @unchecked Sendable {}
public final class SecIdentity: NSObject, @unchecked Sendable {}

public let errSecNotTrusted: OSStatus = -67843
public let kSecRevocationOCSPMethod: CFOptionFlags = 1
public let kSecRevocationCRLMethod: CFOptionFlags = 2
public let kSecRevocationPreferCRL: CFOptionFlags = 4
public let kSecRevocationRequirePositiveResponse: CFOptionFlags = 8
public let kSecRevocationNetworkAccessDisabled: CFOptionFlags = 16
public let kSecRevocationUseAnyAvailableMethod: CFOptionFlags = 3

/// A DER certificate begins with a sequence: anything else is none.
public func SecCertificateCreateWithData(_ allocator: Any?, _ data: CFData) -> SecCertificate? {
    let data = data as Data
    return data.count > 4 && data.first == 0x30 ? SecCertificate(data) : nil
}
public func SecCertificateCopyData(_ certificate: SecCertificate) -> CFData { certificate.data as NSData }
public func SecCertificateCopySubjectSummary(_ certificate: SecCertificate) -> CFString? { nil }
public func SecCertificateCopyKey(_ certificate: SecCertificate) -> SecKey? { nil }

public func SecPolicyCreateSSL(_ server: Bool, _ hostname: CFString?) -> SecPolicy { SecPolicy() }
public func SecPolicyCreateBasicX509() -> SecPolicy { SecPolicy() }
public func SecPolicyCreateRevocation(_ revocationFlags: CFOptionFlags) -> SecPolicy? { SecPolicy() }

private final class Chains: @unchecked Sendable {
    static let shared = Chains()
    private let lock = NSLock()
    private var chains: [(trust: () -> SecTrust?, certificates: [SecCertificate])] = []
    subscript(_ trust: SecTrust) -> [SecCertificate] {
        get { lock.withLock { chains.first { $0.trust() === trust }?.certificates ?? [] } }
        set { lock.withLock { chains.removeAll { $0.trust() == nil }; chains.append(({ [weak trust] in trust }, newValue)) } }
    }
}

@discardableResult public func SecTrustCreateWithCertificates(_ certificates: CFTypeRef, _ policies: CFTypeRef?, _ trust: UnsafeMutablePointer<SecTrust?>) -> OSStatus {
    let made = SecTrust()
    Chains.shared[made] = (certificates as? SecCertificate).map { [$0] } ?? (certificates as? NSArray)?.compactMap { $0 as? SecCertificate } ?? []
    trust.pointee = made
    return errSecSuccess
}
@discardableResult public func SecTrustSetPolicies(_ trust: SecTrust, _ policies: CFTypeRef) -> OSStatus { errSecSuccess }
@discardableResult public func SecTrustSetAnchorCertificates(_ trust: SecTrust, _ anchorCertificates: CFArray?) -> OSStatus { errSecSuccess }
@discardableResult public func SecTrustSetAnchorCertificatesOnly(_ trust: SecTrust, _ anchorCertificatesOnly: Bool) -> OSStatus { errSecSuccess }
@discardableResult public func SecTrustSetNetworkFetchAllowed(_ trust: SecTrust, _ allowFetch: Bool) -> OSStatus { errSecSuccess }
public func SecTrustEvaluateWithError(_ trust: SecTrust, _ error: UnsafeMutablePointer<CFError?>?) -> Bool {
    error?.pointee = NSError(domain: "NSOSStatusErrorDomain", code: Int(errSecNotTrusted), userInfo: [NSLocalizedDescriptionKey: "Certificates are not judged here"])
    return false
}
@discardableResult public func SecTrustEvaluate(_ trust: SecTrust, _ result: UnsafeMutablePointer<SecTrustResultType>?) -> OSStatus { result?.pointee = .recoverableTrustFailure; return errSecSuccess }
@discardableResult public func SecTrustGetTrustResult(_ trust: SecTrust, _ result: UnsafeMutablePointer<SecTrustResultType>) -> OSStatus { result.pointee = .recoverableTrustFailure; return errSecSuccess }
public func SecTrustCopyCertificateChain(_ trust: SecTrust) -> CFArray? { NSArray(array: Chains.shared[trust]) }
public func SecTrustGetCertificateCount(_ trust: SecTrust) -> CFIndex { Chains.shared[trust].count }
public func SecTrustGetCertificateAtIndex(_ trust: SecTrust, _ ix: CFIndex) -> SecCertificate? {
    let chain = Chains.shared[trust]
    return chain.indices.contains(ix) ? chain[ix] : nil
}
public func SecTrustCopyKey(_ trust: SecTrust) -> SecKey? { nil }
public func SecTrustCopyPublicKey(_ trust: SecTrust) -> SecKey? { nil }

#if canImport(FoundationNetworking)
import FoundationNetworking
extension URLCredential {
    /// A certificate of the client's: no server here asks for one.
    public convenience init(identity: SecIdentity, certificates: [Any]?, persistence: URLCredential.Persistence) { self.init(user: "", password: "", persistence: persistence) }
}
#endif
public func SecIdentityGetTypeID() -> UInt { 1 }
