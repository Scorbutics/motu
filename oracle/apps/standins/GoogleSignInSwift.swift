// Google Sign-In's button by its public documentation: its words, and none of Google's own mark.
@_exported import GoogleSignIn
import SwiftUI

public enum GoogleSignInButtonColorScheme: String, CaseIterable, Identifiable { case light, dark; public var id: String { rawValue } }
public enum GoogleSignInButtonStyle: String, CaseIterable, Identifiable { case standard, wide, icon; public var id: String { rawValue } }
public enum GoogleSignInButtonState: String, CaseIterable, Identifiable { case normal, disabled, pressed; public var id: String { rawValue } }
public final class GoogleSignInButtonViewModel: ObservableObject {
    @Published public var scheme: GoogleSignInButtonColorScheme
    @Published public var style: GoogleSignInButtonStyle
    @Published public var state: GoogleSignInButtonState
    public init(scheme: GoogleSignInButtonColorScheme = .light, style: GoogleSignInButtonStyle = .standard, state: GoogleSignInButtonState = .normal) { self.scheme = scheme; self.style = style; self.state = state }
}
public struct GoogleSignInButton: View {
    @ObservedObject var model: GoogleSignInButtonViewModel
    let action: () -> Void
    public init(viewModel: GoogleSignInButtonViewModel, action: @escaping () -> Void) { model = viewModel; self.action = action }
    public init(scheme: GoogleSignInButtonColorScheme = .light, style: GoogleSignInButtonStyle = .standard, state: GoogleSignInButtonState = .normal, action: @escaping () -> Void) { self.init(viewModel: GoogleSignInButtonViewModel(scheme: scheme, style: style, state: state), action: action) }
    public var body: some View {
        Button(action: action) {
            Text(model.style == .icon ? "G" : model.style == .wide ? "Sign in with Google" : "Sign in").font(.system(size: 14, weight: .bold)).padding(.horizontal, 12).frame(height: 40)
                .foregroundStyle(model.scheme == .dark ? .white : Color(white: 0.46)).background(model.scheme == .dark ? Color(red: 0.26, green: 0.52, blue: 0.96) : .white).clipShape(RoundedRectangle(cornerRadius: 2)).shadow(radius: 1)
        }.buttonStyle(.plain).disabled(model.state == .disabled)
    }
}
