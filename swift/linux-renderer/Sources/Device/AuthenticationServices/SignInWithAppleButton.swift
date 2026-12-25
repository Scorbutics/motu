public import Foundation
public import SwiftUI

/// The button by its words and colours; its mark is the symbol an app would name. There is no account to sign in with:
/// what it asks for is told, and it ends as cancelled.
@MainActor @preconcurrency public struct SignInWithAppleButton: View {
    public struct Label: Sendable {
        let words: String
        public static let signIn = Label(words: "Sign in with Apple"), `continue` = Label(words: "Continue with Apple"), signUp = Label(words: "Sign up with Apple")
    }
    public struct Style: Sendable {
        let back: Color, front: Color, outlined: Bool
        public static let black = Style(back: .black, front: .white, outlined: false), white = Style(back: .white, front: .black, outlined: false), whiteOutline = Style(back: .white, front: .black, outlined: true)
    }
    let label: Label
    let onRequest: (ASAuthorizationAppleIDRequest) -> Void
    let onCompletion: (Result<ASAuthorization, any Error>) -> Void
    @Environment(\.signInWithAppleButtonStyle) private var style

    nonisolated public init(_ label: Label = .signIn, onRequest: @escaping (ASAuthorizationAppleIDRequest) -> Void, onCompletion: @escaping (Result<ASAuthorization, any Error>) -> Void) {
        self.label = label; self.onRequest = onRequest; self.onCompletion = onCompletion
        _style = Environment(\.signInWithAppleButtonStyle)
    }
    public var body: some View {
        Button {
            onRequest(ASAuthorizationAppleIDProvider().createRequest())
            onCompletion(.failure(ASAuthorizationError(.canceled)))
        } label: {
            // Its text is 43 % of its height, as Apple's guidelines for the button say.
            GeometryReader { g in
                HStack(spacing: g.size.height * 0.1) {
                    Image(systemName: "apple.logo")
                    Text(verbatim: label.words)
                }
                .font(.system(size: g.size.height * 0.43, weight: .medium))
                .lineLimit(1).minimumScaleFactor(0.5)
                .foregroundColor(style.front)
                .frame(width: g.size.width, height: g.size.height)
                .background(RoundedRectangle(cornerRadius: 6).fill(style.back))
                .overlay { if style.outlined { RoundedRectangle(cornerRadius: 6).stroke(Color.black, lineWidth: 1) } }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(verbatim: label.words))
    }
}
private struct SignInWithAppleButtonStyleKey: EnvironmentKey { static let defaultValue = SignInWithAppleButton.Style.black }
extension EnvironmentValues { var signInWithAppleButtonStyle: SignInWithAppleButton.Style { get { self[SignInWithAppleButtonStyleKey.self] } set { self[SignInWithAppleButtonStyleKey.self] = newValue } } }
extension View { nonisolated public func signInWithAppleButtonStyle(_ style: SignInWithAppleButton.Style) -> some View { environment(\.signInWithAppleButtonStyle, style) } }
