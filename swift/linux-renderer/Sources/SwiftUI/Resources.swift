// The views and modifiers iOS 26's SDK lets a localized resource title, beside the initializers a literal takes, never
// in their place: a literal is a LocalizedStringKey.
public import AppleAdditions
public import Foundation
public import OpenSwiftUI

extension Text {
    @_disfavoredOverload public init(_ resource: LocalizedStringResource) { self.init(verbatim: String(localized: resource)) }
}
extension Label where Title == Text, Icon == Image {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, systemImage name: String) { self.init(String(localized: resource), systemImage: name) }
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, image name: String) { self.init(String(localized: resource), image: name) }
}
extension Button where Label == Text {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, action: @escaping @MainActor () -> Void) { self.init(String(localized: resource), action: action) }
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, role: ButtonRole?, action: @escaping @MainActor () -> Void) { self.init(String(localized: resource), role: role, action: action) }
}
extension Button where Label == OpenSwiftUI.Label<Text, Image> {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, systemImage: String, action: @escaping @MainActor () -> Void) { self.init(String(localized: resource), systemImage: systemImage, action: action) }
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, systemImage: String, role: ButtonRole?, action: @escaping @MainActor () -> Void) { self.init(String(localized: resource), systemImage: systemImage, role: role, action: action) }
}
extension Section where Parent == Text, Content: View, Footer == EmptyView {
    @_disfavoredOverload public init(_ resource: LocalizedStringResource, @ViewBuilder content: () -> Content) { self.init(String(localized: resource), content: content) }
}
extension Toggle where Label == Text {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, isOn: Binding<Bool>) { self.init(String(localized: resource), isOn: isOn) }
}
extension Toggle where Label == OpenSwiftUI.Label<Text, Image> {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, systemImage: String, isOn: Binding<Bool>) { self.init(String(localized: resource), systemImage: systemImage, isOn: isOn) }
}
extension TextField where Label == Text {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, text: Binding<String>) { self.init(String(localized: resource), text: text) }
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, text: Binding<String>, prompt: Text?) { self.init(String(localized: resource), text: text, prompt: prompt) }
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, text: Binding<String>, axis: Axis) { self.init(String(localized: resource), text: text, axis: axis) }
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, text: Binding<String>, prompt: Text?, axis: Axis) { self.init(String(localized: resource), text: text, prompt: prompt, axis: axis) }
}
extension SecureField where Label == Text {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, text: Binding<String>) { self.init(String(localized: resource), text: text) }
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, text: Binding<String>, prompt: Text?) { self.init(String(localized: resource), text: text, prompt: prompt) }
}
extension Picker where Label == Text {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, selection: Binding<SelectionValue>, @ViewBuilder content: () -> Content) { self.init(String(localized: resource), selection: selection, content: content) }
}
extension NavigationLink where Label == Text {
    @_disfavoredOverload public init(_ resource: LocalizedStringResource, @ViewBuilder destination: () -> Destination) { self.init(String(localized: resource), destination: destination) }
}
extension NavigationLink where Label == Text, Destination == Never {
    @_disfavoredOverload public init<P: Hashable>(_ resource: LocalizedStringResource, value: P?) { self.init(String(localized: resource), value: value) }
}
extension Link where Label == Text {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, destination: URL) { self.init(String(localized: resource), destination: destination) }
}
extension GroupBox where Label == Text {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, @ViewBuilder content: () -> Content) { self.init(String(localized: resource), content: content) }
}
extension DisclosureGroup where Label == Text {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, @ViewBuilder content: @escaping () -> Content) { self.init(String(localized: resource), content: content) }
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, isExpanded: Binding<Bool>, @ViewBuilder content: @escaping () -> Content) { self.init(String(localized: resource), isExpanded: isExpanded, content: content) }
}
extension ProgressView where CurrentValueLabel == EmptyView {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource) where Label == Text { self.init(String(localized: resource)) }
}
extension Menu where Label == Text, Content: View {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, @ViewBuilder content: () -> Content) { self.init(String(localized: resource), content: content) }
}
extension LabeledContent where Label == Text, Content == Text {
    @_disfavoredOverload nonisolated public init<S: StringProtocol>(_ resource: LocalizedStringResource, value: S) { self.init(String(localized: resource), value: value) }
}
extension LabeledContent where Label == Text, Content: View {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, @ViewBuilder content: () -> Content) { self.init(String(localized: resource), content: content) }
}
extension ContentUnavailableView where Label == OpenSwiftUI.Label<Text, Image>, Description == Text?, Actions == EmptyView {
    @_disfavoredOverload nonisolated public init(_ resource: LocalizedStringResource, systemImage name: String, description: Text? = nil) { self.init(String(localized: resource), systemImage: name, description: description) }
}

extension View {
    @_disfavoredOverload nonisolated public func navigationTitle(_ resource: LocalizedStringResource) -> some View { navigationTitle(String(localized: resource)) }
    @_disfavoredOverload nonisolated public func help(_ resource: LocalizedStringResource) -> some View { help(String(localized: resource)) }
    @_disfavoredOverload nonisolated public func accessibilityLabel(_ resource: LocalizedStringResource) -> ModifiedContent<Self, AccessibilityAttachmentModifier> { accessibilityLabel(Text(String(localized: resource))) }
    @_disfavoredOverload nonisolated public func accessibilityHint(_ resource: LocalizedStringResource) -> ModifiedContent<Self, AccessibilityAttachmentModifier> { accessibilityHint(Text(String(localized: resource))) }
    @_disfavoredOverload nonisolated public func searchable(text: Binding<String>, placement: SearchFieldPlacement = .automatic, prompt: LocalizedStringResource) -> some View { searchable(text: text, placement: placement, prompt: Text(String(localized: prompt))) }

    @_disfavoredOverload nonisolated public func alert<A: View>(_ resource: LocalizedStringResource, isPresented: Binding<Bool>, @ViewBuilder actions: () -> A) -> some View { alert(Text(String(localized: resource)), isPresented: isPresented, actions: actions) }
    @_disfavoredOverload nonisolated public func alert<A: View, M: View>(_ resource: LocalizedStringResource, isPresented: Binding<Bool>, @ViewBuilder actions: () -> A, @ViewBuilder message: () -> M) -> some View { alert(Text(String(localized: resource)), isPresented: isPresented, actions: actions, message: message) }
    @_disfavoredOverload nonisolated public func alert<A: View, T>(_ resource: LocalizedStringResource, isPresented: Binding<Bool>, presenting data: T?, @ViewBuilder actions: (T) -> A) -> some View { alert(Text(String(localized: resource)), isPresented: isPresented, presenting: data, actions: actions) }
    @_disfavoredOverload nonisolated public func alert<A: View, M: View, T>(_ resource: LocalizedStringResource, isPresented: Binding<Bool>, presenting data: T?, @ViewBuilder actions: (T) -> A, @ViewBuilder message: (T) -> M) -> some View { alert(Text(String(localized: resource)), isPresented: isPresented, presenting: data, actions: actions, message: message) }
    @_disfavoredOverload nonisolated public func confirmationDialog<A: View>(_ resource: LocalizedStringResource, isPresented: Binding<Bool>, titleVisibility: Visibility = .automatic, @ViewBuilder actions: () -> A) -> some View { confirmationDialog(Text(String(localized: resource)), isPresented: isPresented, titleVisibility: titleVisibility, actions: actions) }
    @_disfavoredOverload nonisolated public func confirmationDialog<A: View, M: View>(_ resource: LocalizedStringResource, isPresented: Binding<Bool>, titleVisibility: Visibility = .automatic, @ViewBuilder actions: () -> A, @ViewBuilder message: () -> M) -> some View { confirmationDialog(Text(String(localized: resource)), isPresented: isPresented, titleVisibility: titleVisibility, actions: actions, message: message) }
    @_disfavoredOverload nonisolated public func confirmationDialog<A: View, M: View, T>(_ resource: LocalizedStringResource, isPresented: Binding<Bool>, titleVisibility: Visibility = .automatic, presenting data: T?, @ViewBuilder actions: (T) -> A, @ViewBuilder message: (T) -> M) -> some View { confirmationDialog(Text(String(localized: resource)), isPresented: isPresented, titleVisibility: titleVisibility, presenting: data, actions: actions, message: message) }
}
