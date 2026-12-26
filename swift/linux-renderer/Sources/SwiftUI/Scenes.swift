// Scenes, windows and the smaller modifiers an iPhone app names beside its screens, from their documentation.
//
//   DocumentGroup        iOS begins with the browser of the person's documents, which the system draws. Here there are
//                        none and no browser: the app begins in a new document, under a bar with its name
//   openWindow           an iPhone has one window: nothing opens
//   badge                on a tab or a row: kept from the app's way, NOT DRAWN
//   defersSystemGestures, accessibilityScrollAction, a rotor's content: said to the system, which is not here
public import AppleAdditions
public import Foundation
@_spi(Headless) public import OpenSwiftUI
public import UIKit
#if canImport(OpenCombine)
public import OpenCombine
#endif

// MARK: - Documents

public struct FileDocumentConfiguration<Document: FileDocument> {
    @Binding public var document: Document
    public var fileURL: URL?
    public var isEditable: Bool
}
public struct ReferenceFileDocumentConfiguration<Document: ReferenceFileDocument> {
    @ObservedObject public var document: Document
    public var fileURL: URL?
    public var isEditable: Bool
}

public struct DocumentGroup<Document, Content: View>: Scene {
    private let make: () -> AnyView
    public var body: some Scene { WindowGroup { make() } }
}
extension DocumentGroup where Document: FileDocument {
    nonisolated public init(newDocument: @autoclosure @escaping @Sendable () -> Document, @ViewBuilder editor: @escaping (FileDocumentConfiguration<Document>) -> Content) {
        make = { AnyView(ValueDocument(made: newDocument(), editor: editor)) }
    }
    /// A viewer with nothing to view.
    nonisolated public init(viewing documentType: Document.Type, @ViewBuilder viewer: @escaping (FileDocumentConfiguration<Document>) -> Content) {
        make = { AnyView(EmptyView()) }
    }
}
extension DocumentGroup where Document: ReferenceFileDocument {
    nonisolated public init(newDocument: @escaping @Sendable () -> Document, @ViewBuilder editor: @escaping (ReferenceFileDocumentConfiguration<Document>) -> Content) {
        make = { AnyView(ObjectDocument(made: newDocument(), editor: editor)) }
    }
    nonisolated public init(viewing documentType: Document.Type, @ViewBuilder viewer: @escaping (ReferenceFileDocumentConfiguration<Document>) -> Content) {
        make = { AnyView(EmptyView()) }
    }
}
private struct ValueDocument<Document: FileDocument, Content: View>: View {
    @State var made: Document
    let editor: (FileDocumentConfiguration<Document>) -> Content
    var body: some View {
        NavigationStack { editor(.init(document: $made, fileURL: nil, isEditable: true)).navigationTitle("Untitled").navigationBarTitleDisplayMode(.inline) }
    }
}
private struct ObjectDocument<Document: ReferenceFileDocument, Content: View>: View {
    @StateObject var made: Document
    let editor: (ReferenceFileDocumentConfiguration<Document>) -> Content
    init(made: @autoclosure @escaping () -> Document, editor: @escaping (ReferenceFileDocumentConfiguration<Document>) -> Content) {
        _made = StateObject(wrappedValue: made())
        self.editor = editor
    }
    var body: some View {
        NavigationStack { editor(.init(document: made, fileURL: nil, isEditable: true)).navigationTitle("Untitled").navigationBarTitleDisplayMode(.inline) }
    }
}

// MARK: - The environment

@MainActor @preconcurrency public struct OpenWindowAction {
    nonisolated init() {}
    public func callAsFunction(id: String) {}
    public func callAsFunction<D: Codable & Hashable>(value: D) {}
    public func callAsFunction<D: Codable & Hashable>(id: String, value: D) {}
}
@MainActor @preconcurrency public struct DismissWindowAction {
    nonisolated init() {}
    public func callAsFunction() {}
    public func callAsFunction(id: String) {}
    public func callAsFunction<D: Codable & Hashable>(value: D) {}
    public func callAsFunction<D: Codable & Hashable>(id: String, value: D) {}
}
public enum Prominence: Sendable, Hashable { case standard, increased }
public struct TabBarPlacement: Hashable, Sendable {
    private let name: String
    public static let bottomBar = Self(name: "bottomBar"), topBar = Self(name: "topBar"), sidebar = Self(name: "sidebar"), pageIndicator = Self(name: "pageIndicator")
}
private struct UndoManagerKey: EnvironmentKey { nonisolated(unsafe) static let defaultValue: UndoManager? = nil }
private struct ProminenceKey: EnvironmentKey { static let defaultValue = Prominence.standard }
extension EnvironmentValues {
    public var openWindow: OpenWindowAction { OpenWindowAction() }
    public var dismissWindow: DismissWindowAction { DismissWindowAction() }
    public var undoManager: UndoManager? { self[UndoManagerKey.self] }
    public var supportsImagePlayground: Bool { false }
    public var tabBarPlacement: TabBarPlacement? { nil }
    public var headerProminence: Prominence { get { self[ProminenceKey.self] } set { self[ProminenceKey.self] = newValue } }
    /// What `scrollIndicators(_:axes:)` asked for is the scroll view's own: a view that asks is told the default.
    public var verticalScrollIndicatorVisibility: ScrollIndicatorVisibility { .automatic }
    public var horizontalScrollIndicatorVisibility: ScrollIndicatorVisibility { .automatic }
    public var disableAutocorrection: Bool? { get { autocorrectionDisabled } set { autocorrectionDisabled = newValue ?? false } }
}

// MARK: - Modifiers

extension View {
    nonisolated public func badge(_ count: Int) -> some View { self }
    nonisolated public func badge(_ label: Text?) -> some View { self }
    nonisolated public func badge(_ key: LocalizedStringKey) -> some View { self }
    @_disfavoredOverload nonisolated public func badge<S: StringProtocol>(_ label: S) -> some View { self }
    nonisolated public func badgeProminence(_ prominence: BadgeProminence) -> some View { self }

    /// The header drawn larger, not drawn: the value alone is kept, for a view that reads it.
    nonisolated public func headerProminence(_ prominence: Prominence) -> some View { environment(\.headerProminence, prominence) }
    nonisolated public func defersSystemGestures(on edges: Edge.Set) -> some View { self }
    nonisolated public func accessibilityScrollAction(_ handler: @escaping (Edge) -> Void) -> some View { self }

    /// The title, which the person renames from its menu: no menu here.
    nonisolated public func navigationTitle(_ title: Binding<String>) -> some View { navigationTitle(Text(title.wrappedValue)) }

    /// Told when the share of the view its scroll view shows passes the threshold, both ways.
    nonisolated public func onScrollVisibilityChange(threshold: Double = 0.5, _ action: @escaping (Bool) -> Void) -> some View {
        onGeometryChange(for: Bool.self) { proxy in
            let size = proxy.size
            guard let shown = proxy.bounds(of: .scrollView), size.width > 0, size.height > 0 else { return false }
            let part = shown.intersection(CGRect(origin: .zero, size: size))
            return !part.isNull && part.width > 0 && part.height > 0 && Double(part.width * part.height / (size.width * size.height)) >= threshold
        } action: { action($0) }
    }
}
public struct BadgeProminence: Hashable, Sendable {
    private let level: Int
    public static let decreased = Self(level: 0), standard = Self(level: 1), increased = Self(level: 2)
}

extension EdgeInsets {
    public init(_ insets: NSDirectionalEdgeInsets) { self.init(top: insets.top, leading: insets.leading, bottom: insets.bottom, trailing: insets.trailing) }
}
extension NSDirectionalEdgeInsets {
    public init(_ insets: EdgeInsets) { self.init(top: insets.top, leading: insets.leading, bottom: insets.bottom, trailing: insets.trailing) }
}

// MARK: - A rotor's content

@MainActor @preconcurrency public protocol AccessibilityRotorContent {}
public struct AccessibilityRotorEntry<ID: Hashable>: AccessibilityRotorContent {
    nonisolated public init(_ label: Text? = nil, id: ID, textRange: Range<String.Index>? = nil, prepare: @escaping () -> Void = {}) {}
    nonisolated public init(_ labelKey: LocalizedStringKey, id: ID, textRange: Range<String.Index>? = nil, prepare: @escaping () -> Void = {}) {}
    @_disfavoredOverload nonisolated public init<S: StringProtocol>(_ label: S, id: ID, textRange: Range<String.Index>? = nil, prepare: @escaping () -> Void = {}) {}
}
public struct EmptyAccessibilityRotorContent: AccessibilityRotorContent { nonisolated public init() {} }
@resultBuilder public struct AccessibilityRotorContentBuilder {
    public static func buildExpression<C: AccessibilityRotorContent>(_ content: C) -> some AccessibilityRotorContent { content }
    public static func buildBlock<each C: AccessibilityRotorContent>(_ content: repeat each C) -> some AccessibilityRotorContent { EmptyAccessibilityRotorContent() }
    public static func buildIf<C: AccessibilityRotorContent>(_ content: C?) -> some AccessibilityRotorContent { EmptyAccessibilityRotorContent() }
}
extension ForEach: @preconcurrency AccessibilityRotorContent where Content: AccessibilityRotorContent {}
public struct AccessibilitySystemRotor: Sendable {
    private let name: String
    public static func links(visited: Bool) -> Self { Self(name: "links") }
    public static var links: Self { Self(name: "links") }
    public static func headings(level: AccessibilityHeadingLevel) -> Self { Self(name: "headings") }
    public static var headings: Self { Self(name: "headings") }
    public static var boldText: Self { Self(name: "boldText") }
    public static var italicText: Self { Self(name: "italicText") }
    public static var underlineText: Self { Self(name: "underlineText") }
    public static var misspelledWords: Self { Self(name: "misspelledWords") }
    public static var images: Self { Self(name: "images") }
    public static var textFields: Self { Self(name: "textFields") }
    public static var tables: Self { Self(name: "tables") }
    public static var lists: Self { Self(name: "lists") }
    public static var landmarks: Self { Self(name: "landmarks") }
}
extension View {
    nonisolated public func accessibilityRotor<C: AccessibilityRotorContent>(_ label: LocalizedStringKey, @AccessibilityRotorContentBuilder entries: @escaping () -> C) -> some View { self }
    nonisolated public func accessibilityRotor<C: AccessibilityRotorContent>(_ label: Text, @AccessibilityRotorContentBuilder entries: @escaping () -> C) -> some View { self }
    nonisolated public func accessibilityRotor<C: AccessibilityRotorContent>(_ systemRotor: AccessibilitySystemRotor, @AccessibilityRotorContentBuilder entries: @escaping () -> C) -> some View { self }
    nonisolated public func accessibilityRotorEntry<ID: Hashable>(id: ID, in namespace: Namespace.ID) -> some View { self }
}

// MARK: - SwiftUI in a cell

/// A cell's content, a SwiftUI view: what a cell is given is the hosting controller's own view.
public struct UIHostingConfiguration<Content: View, Background: View>: UIContentConfiguration {
    let content: Content, background: Background
    var insets = EdgeInsets(top: 11, leading: 16, bottom: 11, trailing: 16)
    @MainActor @preconcurrency public func makeContentView() -> any UIView & UIContentView {
        let view = HostedContent(self)
        let hosting = UIHostingController(rootView: content.padding(insets).background(background))
        view.hosting = hosting
        hosting.view.frame = view.bounds
        hosting.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(hosting.view)
        return view
    }
    public func updated(for state: any UIConfigurationState) -> Self { self }
    public func margins(_ edges: Edge.Set = .all, _ length: CGFloat) -> Self {
        var copy = self
        if edges.contains(.top) { copy.insets.top = length }
        if edges.contains(.bottom) { copy.insets.bottom = length }
        if edges.contains(.leading) { copy.insets.leading = length }
        if edges.contains(.trailing) { copy.insets.trailing = length }
        return copy
    }
    public func margins(_ edges: Edge.Set = .all, _ insets: EdgeInsets) -> Self {
        margins(edges.intersection(.top), insets.top).margins(edges.intersection(.bottom), insets.bottom).margins(edges.intersection(.leading), insets.leading).margins(edges.intersection(.trailing), insets.trailing)
    }
    public func minSize(width: CGFloat? = nil, height: CGFloat? = nil) -> Self { self }
}
extension UIHostingConfiguration where Background == EmptyView {
    public init(@ViewBuilder content: () -> Content) { self.content = content(); background = EmptyView() }
    public func background<S: ShapeStyle>(_ style: S) -> UIHostingConfiguration<Content, some View> { background { Rectangle().fill(style) } }
    public func background<B: View>(@ViewBuilder content background: () -> B) -> UIHostingConfiguration<Content, B> {
        var made = UIHostingConfiguration<Content, B>(content: content, background: background())
        made.insets = insets
        return made
    }
}
private final class HostedContent: UIView, UIContentView {
    var configuration: any UIContentConfiguration
    var hosting: UIViewController?
    init(_ configuration: any UIContentConfiguration) { self.configuration = configuration; super.init(frame: .zero) }
    required init?(coder: NSCoder) { nil }
}
