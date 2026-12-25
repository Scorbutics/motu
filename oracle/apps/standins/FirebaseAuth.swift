// Firebase Authentication by its public documentation (FirebaseCore.swift says why): no one is signed in, and signing in fails
// as it does with no network.
@_exported import FirebaseCore
import Foundation

public let AuthErrorDomain = "FIRAuthErrorDomain"
public struct AuthErrorCode: Error, Equatable, Sendable {
    public enum Code: Int, Sendable {
        case invalidCustomToken = 17000, invalidCredential = 17004, userDisabled = 17005, operationNotAllowed = 17006, emailAlreadyInUse = 17007, invalidEmail = 17008, wrongPassword = 17009, tooManyRequests = 17010, userNotFound = 17011
        case accountExistsWithDifferentCredential = 17012, requiresRecentLogin = 17014, noSuchProvider = 17016, invalidUserToken = 17017, networkError = 17020, userTokenExpired = 17021, invalidAPIKey = 17023, credentialAlreadyInUse = 17025, weakPassword = 17026
        case missingEmail = 17034, missingPhoneNumber = 17041, invalidPhoneNumber = 17042, missingVerificationCode = 17043, invalidVerificationCode = 17044, sessionExpired = 17051, quotaExceeded = 17052, webContextCancelled = 17058, keychainError = 17995, internalError = 17999
    }
    public let code: Code
    public init(_ code: Code) { self.code = code }
    public init?(rawValue: Int) { guard let c = Code(rawValue: rawValue) else { return nil }; code = c }
    public var rawValue: Int { code.rawValue }
    public var errorCode: Int { code.rawValue }
    public static let networkError = Code.networkError, invalidEmail = Code.invalidEmail, wrongPassword = Code.wrongPassword, userNotFound = Code.userNotFound, emailAlreadyInUse = Code.emailAlreadyInUse, weakPassword = Code.weakPassword, requiresRecentLogin = Code.requiresRecentLogin, invalidCredential = Code.invalidCredential, tooManyRequests = Code.tooManyRequests, userDisabled = Code.userDisabled, operationNotAllowed = Code.operationNotAllowed, credentialAlreadyInUse = Code.credentialAlreadyInUse, internalError = Code.internalError
    public static func ~= (a: Code, b: AuthErrorCode) -> Bool { a == b.code }
}
private let offline = NSError(domain: AuthErrorDomain, code: 17020, userInfo: [NSLocalizedDescriptionKey: "Network error (such as timeout, interrupted connection or unreachable host) has occurred."])

public protocol UserInfo: NSObjectProtocol {
    var providerID: String { get }
    var uid: String { get }
    var displayName: String? { get }
    var photoURL: URL? { get }
    var email: String? { get }
    var phoneNumber: String? { get }
}
public final class UserMetadata: NSObject { public var lastSignInDate: Date?, creationDate: Date? }
public final class UserProfileChangeRequest: NSObject {
    public var displayName: String?, photoURL: URL?
    public func commitChanges(completion: ((Error?) -> Void)? = nil) { completion?(offline) }
    public func commitChanges() async throws { throw offline }
}
/// No one is ever signed in: there is none of these.
open class User: NSObject, UserInfo, @unchecked Sendable {
    public var providerID = "", uid = "", displayName: String?, photoURL: URL?, email: String?, phoneNumber: String?
    public var isAnonymous = false, isEmailVerified = false, refreshToken: String?, providerData: [UserInfo] = [], metadata = UserMetadata(), tenantID: String?
    override init() {}
    public func createProfileChangeRequest() -> UserProfileChangeRequest { UserProfileChangeRequest() }
    public func delete(completion: ((Error?) -> Void)? = nil) { completion?(offline) }
    public func delete() async throws { throw offline }
    public func reload(completion: ((Error?) -> Void)? = nil) { completion?(offline) }
    public func reload() async throws { throw offline }
    public func getIDToken(completion: ((String?, Error?) -> Void)?) { completion?(nil, offline) }
    public func getIDToken(forcingRefresh: Bool = false) async throws -> String { throw offline }
    public func sendEmailVerification(completion: ((Error?) -> Void)? = nil) { completion?(offline) }
    public func sendEmailVerification() async throws { throw offline }
    public func updatePassword(to password: String, completion: ((Error?) -> Void)? = nil) { completion?(offline) }
    public func updatePassword(to password: String) async throws { throw offline }
    public func updateEmail(to email: String, completion: ((Error?) -> Void)? = nil) { completion?(offline) }
    public func updateEmail(to email: String) async throws { throw offline }
    public func sendEmailVerification(beforeUpdatingEmail email: String, completion: ((Error?) -> Void)? = nil) { completion?(offline) }
    public func sendEmailVerification(beforeUpdatingEmail email: String) async throws { throw offline }
    public func link(with credential: AuthCredential, completion: ((AuthDataResult?, Error?) -> Void)? = nil) { completion?(nil, offline) }
    @discardableResult public func link(with credential: AuthCredential) async throws -> AuthDataResult { throw offline }
    public func reauthenticate(with credential: AuthCredential, completion: ((AuthDataResult?, Error?) -> Void)? = nil) { completion?(nil, offline) }
    @discardableResult public func reauthenticate(with credential: AuthCredential) async throws -> AuthDataResult { throw offline }
    public func unlink(fromProvider provider: String) async throws -> User { throw offline }
}
public final class AdditionalUserInfo: NSObject { public var providerID = "", isNewUser = false, username: String?, profile: [String: Any]? }
public final class AuthDataResult: NSObject, @unchecked Sendable { public let user = User(); public var additionalUserInfo: AdditionalUserInfo?, credential: AuthCredential?; override init() {} }
open class AuthCredential: NSObject, @unchecked Sendable { public let provider: String; init(_ provider: String) { self.provider = provider } }
public final class OAuthCredential: AuthCredential, @unchecked Sendable { public var idToken: String?, accessToken: String?, secret: String? }
public final class PhoneAuthCredential: AuthCredential, @unchecked Sendable {}
public enum AuthProviderID: String, Sendable { case apple = "apple.com", email = "password", facebook = "facebook.com", google = "google.com", gitHub = "github.com", phone, twitter = "twitter.com" }
public final class EmailAuthProvider: NSObject {
    public static let id = "password"
    public class func credential(withEmail email: String, password: String) -> AuthCredential { AuthCredential(id) }
    public class func credential(withEmail email: String, link: String) -> AuthCredential { AuthCredential(id) }
}
public final class GoogleAuthProvider: NSObject {
    public static let id = "google.com"
    public class func credential(withIDToken idToken: String, accessToken: String) -> AuthCredential { AuthCredential(id) }
}
public final class FacebookAuthProvider: NSObject { public static let id = "facebook.com"; public class func credential(withAccessToken token: String) -> AuthCredential { AuthCredential(id) } }
public final class OAuthProvider: NSObject {
    public class func credential(withProviderID id: String, idToken: String, rawNonce: String?, accessToken: String? = nil) -> OAuthCredential { OAuthCredential(id) }
    public class func credential(providerID id: AuthProviderID, idToken: String, rawNonce: String, accessToken: String? = nil) -> OAuthCredential { OAuthCredential(id.rawValue) }
    public class func appleCredential(withIDToken idToken: String, rawNonce: String?, fullName: PersonNameComponents?) -> OAuthCredential { OAuthCredential("apple.com") }
}
public final class PhoneAuthProvider: NSObject {
    public static let id = "phone"
    public class func provider() -> PhoneAuthProvider { PhoneAuthProvider() }
    public func verifyPhoneNumber(_ number: String, uiDelegate: Any?, completion: ((String?, Error?) -> Void)?) { completion?(nil, offline) }
    public func verifyPhoneNumber(_ number: String, uiDelegate: Any? = nil) async throws -> String { throw offline }
    public func credential(withVerificationID id: String, verificationCode: String) -> PhoneAuthCredential { PhoneAuthCredential(Self.id) }
}
public final class ActionCodeSettings: NSObject { public var url: URL?, handleCodeInApp = false, dynamicLinkDomain: String?; public func setIOSBundleID(_ id: String) {} }
public typealias AuthStateDidChangeListenerHandle = NSObjectProtocol
public typealias IDTokenDidChangeListenerHandle = NSObjectProtocol
extension NSNotification.Name { public static let AuthStateDidChange = NSNotification.Name("FIRAuthStateDidChangeNotification") }

public final class Auth: NSObject, @unchecked Sendable {
    public var shareAuthStateAcrossDevices = false
    private static let one = Auth()
    public class func auth() -> Auth { one }
    public class func auth(app: FirebaseApp) -> Auth { one }
    public var currentUser: User? { nil }
    public var languageCode: String?, tenantID: String?, settings: Any?
    public var app: FirebaseApp? { FirebaseApp.app() }
    /// Told the state there is at once, and none after: it does not change.
    @discardableResult public func addStateDidChangeListener(_ listener: @escaping (Auth, User?) -> Void) -> AuthStateDidChangeListenerHandle { DispatchQueue.main.async { listener(self, nil) }; return NSObject() }
    public func removeStateDidChangeListener(_ handle: AuthStateDidChangeListenerHandle) {}
    @discardableResult public func addIDTokenDidChangeListener(_ listener: @escaping (Auth, User?) -> Void) -> IDTokenDidChangeListenerHandle { addStateDidChangeListener(listener) }
    public func removeIDTokenDidChangeListener(_ handle: IDTokenDidChangeListenerHandle) {}
    private func fail(_ done: ((AuthDataResult?, Error?) -> Void)?) { DispatchQueue.main.async { done?(nil, offline) } }
    public func signIn(withEmail email: String, password: String, completion: ((AuthDataResult?, Error?) -> Void)? = nil) { fail(completion) }
    @discardableResult public func signIn(withEmail email: String, password: String) async throws -> AuthDataResult { throw offline }
    public func signIn(withEmail email: String, link: String, completion: ((AuthDataResult?, Error?) -> Void)? = nil) { fail(completion) }
    @discardableResult public func signIn(withEmail email: String, link: String) async throws -> AuthDataResult { throw offline }
    public func signIn(with credential: AuthCredential, completion: ((AuthDataResult?, Error?) -> Void)? = nil) { fail(completion) }
    @discardableResult public func signIn(with credential: AuthCredential) async throws -> AuthDataResult { throw offline }
    public func signIn(withCustomToken token: String, completion: ((AuthDataResult?, Error?) -> Void)? = nil) { fail(completion) }
    @discardableResult public func signIn(withCustomToken token: String) async throws -> AuthDataResult { throw offline }
    public func signInAnonymously(completion: ((AuthDataResult?, Error?) -> Void)? = nil) { fail(completion) }
    @discardableResult public func signInAnonymously() async throws -> AuthDataResult { throw offline }
    public func createUser(withEmail email: String, password: String, completion: ((AuthDataResult?, Error?) -> Void)? = nil) { fail(completion) }
    @discardableResult public func createUser(withEmail email: String, password: String) async throws -> AuthDataResult { throw offline }
    public func sendPasswordReset(withEmail email: String, completion: ((Error?) -> Void)? = nil) { DispatchQueue.main.async { completion?(offline) } }
    public func sendPasswordReset(withEmail email: String) async throws { throw offline }
    public func sendSignInLink(toEmail email: String, actionCodeSettings: ActionCodeSettings, completion: ((Error?) -> Void)? = nil) { DispatchQueue.main.async { completion?(offline) } }
    public func sendSignInLink(toEmail email: String, actionCodeSettings: ActionCodeSettings) async throws { throw offline }
    public func revokeToken(withAuthorizationCode code: String) async throws { throw offline }
    public func signOut() throws {}
    public func isSignIn(withEmailLink link: String) -> Bool { false }
    public func canHandle(_ url: URL) -> Bool { false }
    public func canHandleNotification(_ info: [AnyHashable: Any]) -> Bool { false }
    public func useEmulator(withHost host: String, port: Int) {}
    public func useUserAccessGroup(_ group: String?) throws {}
    public func getStoredUser(forAccessGroup group: String?) throws -> User? { nil }
}
