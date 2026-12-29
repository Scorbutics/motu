// Google Sign-In by its public documentation (FirebaseCore.swift says why): nobody is signed in, and nobody can be, for
// there is no Google here to ask. A sign-in that is asked for ends as one the person closed.
import Foundation
@_exported import UIKit

public let kGIDSignInErrorDomain = "com.google.GIDSignIn"
public struct GIDSignInError: Error, CustomNSError, Equatable, Sendable {
    public enum Code: Int, Sendable { case unknown = -1, keychain = -2, hasNoAuthInKeychain = -4, canceled = -5, EMM = -6, scopesAlreadyGranted = -8, mismatchWithCurrentUser = -9 }
    public let code: Code
    public init(_ code: Code) { self.code = code }
    public static var errorDomain: String { kGIDSignInErrorDomain }
    public var errorCode: Int { code.rawValue }
    public var localizedDescription: String { "The user canceled the sign-in flow." }
    public static let unknown = Code.unknown, keychain = Code.keychain, hasNoAuthInKeychain = Code.hasNoAuthInKeychain, canceled = Code.canceled
}

extension GIDSignInError.Code { public static func ~= (code: GIDSignInError.Code, error: any Error) -> Bool { (error as? GIDSignInError)?.code == code } }

public final class GIDConfiguration: NSObject, @unchecked Sendable {
    public let clientID: String, serverClientID: String?, hostedDomain: String?, openIDRealm: String?
    public init(clientID: String) { self.clientID = clientID; serverClientID = nil; hostedDomain = nil; openIDRealm = nil }
    public init(clientID: String, serverClientID: String?) { self.clientID = clientID; self.serverClientID = serverClientID; hostedDomain = nil; openIDRealm = nil }
    public init(clientID: String, serverClientID: String?, hostedDomain: String?, openIDRealm: String?) { self.clientID = clientID; self.serverClientID = serverClientID; self.hostedDomain = hostedDomain; self.openIDRealm = openIDRealm }
}
public final class GIDToken: NSObject, @unchecked Sendable {
    public let tokenString: String, expirationDate: Date?
    init(_ text: String) { tokenString = text; expirationDate = nil }
}
public final class GIDProfileData: NSObject, @unchecked Sendable {
    public let email = "", name = "", givenName: String? = nil, familyName: String? = nil, hasImage = false
    public func imageURL(withDimension dimension: UInt) -> URL? { nil }
}
public final class GIDGoogleUser: NSObject, @unchecked Sendable {
    public var userID: String?, profile: GIDProfileData?, grantedScopes: [String]?, idToken: GIDToken?
    public let configuration = GIDConfiguration(clientID: ""), accessToken = GIDToken(""), refreshToken = GIDToken("")
    public func refreshTokensIfNeeded(completion: @escaping (GIDGoogleUser?, (any Error)?) -> Void) { completion(nil, GIDSignInError(.unknown)) }
    @discardableResult public func refreshTokensIfNeeded() async throws -> GIDGoogleUser { throw GIDSignInError(.unknown) }
    public func addScopes(_ scopes: [String], presenting controller: UIViewController, completion: ((GIDSignInResult?, (any Error)?) -> Void)? = nil) { completion?(nil, GIDSignInError(.canceled)) }
    @discardableResult public func addScopes(_ scopes: [String], presenting controller: UIViewController) async throws -> GIDSignInResult { throw GIDSignInError(.canceled) }
}
public final class GIDSignInResult: NSObject, @unchecked Sendable {
    public let user = GIDGoogleUser(), serverAuthCode: String? = nil
}

public final class GIDSignIn: NSObject, @unchecked Sendable {
    public static let sharedInstance = GIDSignIn()
    public var configuration: GIDConfiguration?
    public var currentUser: GIDGoogleUser? { nil }
    public func handle(_ url: URL) -> Bool { false }
    public func hasPreviousSignIn() -> Bool { false }
    public func restorePreviousSignIn(completion: ((GIDGoogleUser?, (any Error)?) -> Void)? = nil) { DispatchQueue.main.async { completion?(nil, GIDSignInError(.hasNoAuthInKeychain)) } }
    @discardableResult public func restorePreviousSignIn() async throws -> GIDGoogleUser { throw GIDSignInError(.hasNoAuthInKeychain) }
    public func signOut() {}
    public func disconnect(completion: (((any Error)?) -> Void)? = nil) { completion?(nil) }
    public func disconnect() async throws {}
    private func ended(_ done: ((GIDSignInResult?, (any Error)?) -> Void)?) { DispatchQueue.main.async { done?(nil, GIDSignInError(.canceled)) } }
    public func signIn(withPresenting controller: UIViewController, completion: ((GIDSignInResult?, (any Error)?) -> Void)? = nil) { ended(completion) }
    public func signIn(withPresenting controller: UIViewController, hint: String?, completion: ((GIDSignInResult?, (any Error)?) -> Void)? = nil) { ended(completion) }
    public func signIn(withPresenting controller: UIViewController, hint: String?, additionalScopes: [String]?, completion: ((GIDSignInResult?, (any Error)?) -> Void)? = nil) { ended(completion) }
    @discardableResult public func signIn(withPresenting controller: UIViewController) async throws -> GIDSignInResult { throw GIDSignInError(.canceled) }
    @discardableResult public func signIn(withPresenting controller: UIViewController, hint: String?) async throws -> GIDSignInResult { throw GIDSignInError(.canceled) }
    @discardableResult public func signIn(withPresenting controller: UIViewController, hint: String?, additionalScopes: [String]?) async throws -> GIDSignInResult { throw GIDSignInError(.canceled) }
}

public enum GIDSignInButtonStyle: Int { case standard, wide, iconOnly }
public enum GIDSignInButtonColorScheme: Int { case dark, light }
public final class GIDSignInButton: UIControl { public var style = GIDSignInButtonStyle.standard, colorScheme = GIDSignInButtonColorScheme.light }
