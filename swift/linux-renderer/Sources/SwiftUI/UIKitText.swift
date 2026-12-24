// UIKit's text views in SwiftUI, on Linux: a UISearchBar, a UITextField and a UITextView, drawn by what they hold
// and edited by the keyboard SwiftUI's fields have (OpenSwiftUI's _HeadlessTextInput). What is typed goes through
// UIKit's Responding.swift, which asks and tells the delegate.
import Foundation
@_spi(Headless) import OpenSwiftUI
import UIKit

/// The text and the editing of a UIKit text view, as SwiftUI's field takes them.
private struct UIKitEdited<Content: View>: View {
    let view: UIView
    @ViewBuilder let content: (Binding<String>, Binding<Bool>) -> Content
    /// Counts the changes UIKit made by itself: what the view holds is no state of SwiftUI's.
    @State private var changes = 0

    var body: some View {
        let _ = changes
        content(
            Binding(get: { UIKitResponding.text(of: view) }, set: { UIKitResponding.typed($0, in: view) }),
            Binding(get: { UIKitResponding.first === view }, set: { _ = $0 ? view.becomeFirstResponder() : view.resignFirstResponder() })
        )
        .onSubmit { UIKitResponding.submitted(view) }
        .onAppear {
            UIKitResponding.onChange(of: view) { changes += 1 }
            UIKitResponding.endEditing = { _HeadlessTextInput.end() }
        }
        .onDisappear { UIKitResponding.onChange(of: view, nil) }
    }
}

/// A search bar at an iPhone's width (CoronaVirusTracker's recording, run 51463261083): 56 points high, a line of a
/// third at its top and bottom, its field 36 high 8 from its sides. WIP: the cancel button's room is not measured;
/// scopes, a prompt and the bookmark are not drawn.
struct UIKitSearchBar: View {
    let bar: UISearchBar
    let updates: Int

    var body: some View {
        UIKitEdited(view: bar) { text, isEditing in
            HStack(spacing: 8) {
                let isEmpty = text.wrappedValue.isEmpty
                // The text in its middle: 36 less a line.
                let vertical = (36 - 22) / 2.0
                TextField(
                    _text: text, prompt: Text(bar.placeholder ?? "").foregroundStyle(.secondary),
                    insets: EdgeInsets(top: vertical, leading: 31 + 1.0 / 3, bottom: vertical, trailing: isEmpty ? 6 : 31), isEditing: isEditing
                )
                .frame(height: 36)
                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color(uiColor: .tertiarySystemFill)))
                .overlay(alignment: .leading) {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(.secondary)
                        .frame(width: 20 + 1.0 / 3)
                        .padding(.leading, 6)
                        .accessibilityHidden(true)
                        .allowsHitTesting(false)
                }
                .overlay(alignment: .trailing) {
                    if !isEmpty {
                        Button { text.wrappedValue = "" } label: {
                            Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Clear text")
                        .padding(.trailing, 6)
                    }
                }
                if bar.showsCancelButton {
                    Button("Cancel") { bar.delegate?.searchBarCancelButtonClicked(bar) }
                }
            }
            .padding(.horizontal, 8)
        }
        .frame(maxWidth: .infinity)
        .frame(height: 56)
        .background { background }
    }

    @ViewBuilder private var background: some View {
        // An image of the app's for the background, an empty one mostly, leaves none.
        if bar.searchBarStyle != .minimal, bar._stubValues.stored("UISearchBar.backgroundImage") == nil {
            (bar.barTintColor.map { Color(uiColor: $0) } ?? Color(uiColor: .systemBackground))
                .overlay(alignment: .top) { line }
                .overlay(alignment: .bottom) { line }
        }
    }

    private var line: some View { Color.black.opacity(0.2).frame(height: 1.0 / 3) }
}

/// A text field: its line of text, or that in a border. WIP: the borders' colours are not measured; the views at its
/// sides are not drawn.
struct UIKitTextField: View {
    let field: UITextField
    let updates: Int

    var body: some View {
        UIKitEdited(view: field) { text, isEditing in
            let prompt = field.attributedPlaceholder.map(UIKitCanvas.text) ?? Text(field.placeholder ?? "")
            TextField(_text: text, prompt: prompt, isEditing: isEditing)
                .font(field.font.map { UIKitCanvas.font($0.motuFace) })
                .foregroundStyle((field._stubValues.stored("UITextField.textColor") as? UIColor).map { AnyShapeStyle(Color(uiColor: $0)) } ?? AnyShapeStyle(.foreground))
        }
        .padding(.horizontal, field.borderStyle == .none ? 0 : 7)
        .padding(.vertical, field.borderStyle == .none ? 0 : 6)
        .background {
            if let color = field.backgroundColor { Color(uiColor: color) }
            if field.borderStyle != .none {
                let shape = RoundedRectangle(cornerRadius: field.borderStyle == .roundedRect ? 5 : 0, style: .continuous)
                shape.fill(Color(uiColor: .systemBackground)).overlay(shape.strokeBorder(Color.black.opacity(0.2), lineWidth: 1.0 / 3))
            }
        }
    }
}

/// A text view: its text from its top, 5 points further in than its insets, UIKit's documented padding. A finger does
/// not scroll it.
struct UIKitTextView: View {
    let view: UITextView
    let updates: Int

    var body: some View {
        let insets = view.textContainerInset
        UIKitEdited(view: view) { text, isEditing in
            let face = (view.font ?? .systemFont(ofSize: 12)).motuFace
            Group {
                if view.isEditable {
                    TextField(_text: text, prompt: nil, axis: .vertical, isEditing: isEditing)
                } else {
                    Text(verbatim: text.wrappedValue).frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .font(UIKitCanvas.font(face))
            .foregroundStyle((view._stubValues.stored("UITextView.textColor") as? UIColor).map { AnyShapeStyle(Color(uiColor: $0)) } ?? AnyShapeStyle(.foreground))
        }
        .padding(EdgeInsets(top: insets.top, leading: insets.left + 5, bottom: insets.bottom, trailing: insets.right + 5))
        .frame(maxWidth: .infinity, maxHeight: view.isScrollEnabled ? .infinity : nil, alignment: .topLeading)
        .background { if let color = view.backgroundColor { Color(uiColor: color) } }
        .clipped()
    }
}
