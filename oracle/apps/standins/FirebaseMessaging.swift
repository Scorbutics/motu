// Firebase Cloud Messaging by its public documentation (FirebaseCore.swift says why): no token and no message comes.
@_exported import FirebaseCore
import Foundation

public protocol MessagingDelegate: NSObjectProtocol { func messaging(_ messaging: Messaging, didReceiveRegistrationToken fcmToken: String?) }
extension MessagingDelegate { public func messaging(_ messaging: Messaging, didReceiveRegistrationToken fcmToken: String?) {} }
public enum MessagingAPNSTokenType: Int, Sendable { case unknown, sandbox, prod }
public final class MessagingMessageInfo: NSObject {}
private let offline = NSError(domain: "com.google.fcm", code: 5, userInfo: [NSLocalizedDescriptionKey: "The operation couldn’t be completed. No APNS token."])
public final class Messaging: NSObject, @unchecked Sendable {
    private static let one = Messaging()
    public class func messaging() -> Messaging { one }
    public weak var delegate: (any MessagingDelegate)?
    public var apnsToken: Data?, isAutoInitEnabled = true
    public var fcmToken: String? { nil }
    public func setAPNSToken(_ token: Data, type: MessagingAPNSTokenType) { apnsToken = token }
    public func token(completion: @escaping (String?, Error?) -> Void) { DispatchQueue.main.async { completion(nil, offline) } }
    public func token() async throws -> String { throw offline }
    public func deleteToken(completion: @escaping (Error?) -> Void) { completion(nil) }
    public func deleteToken() async throws {}
    public func subscribe(toTopic topic: String, completion: ((Error?) -> Void)? = nil) { completion?(offline) }
    public func unsubscribe(fromTopic topic: String, completion: ((Error?) -> Void)? = nil) { completion?(offline) }
    @discardableResult public func appDidReceiveMessage(_ info: [AnyHashable: Any]) -> MessagingMessageInfo { MessagingMessageInfo() }
}
