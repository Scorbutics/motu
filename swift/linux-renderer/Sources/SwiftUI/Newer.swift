// What a newer iOS than the oracle's names, where an app names it as the type of a branch it never takes here
// (oracle/apps/sources.mjs `olderSystem`): never drawn.
public import OpenSwiftUI

public struct GlassButtonStyle: PrimitiveButtonStyle {
    public init() {}
    public func makeBody(configuration: Configuration) -> some View { Button(configuration).buttonStyle(BorderedButtonStyle()) }
}

public struct GlassProminentButtonStyle: PrimitiveButtonStyle {
    public init() {}
    public func makeBody(configuration: Configuration) -> some View { Button(configuration).buttonStyle(BorderedProminentButtonStyle()) }
}

// What only Xcode or a menu bar shows: an app declares it, and nothing of it is on an iPhone's screen.

/// A view or a modifier in Xcode's own library.
public struct LibraryItem {
    public struct Category: Sendable {
        public static let effect = Self(), layout = Self(), control = Self(), other = Self()
    }
    public init<SnippetExpressionType>(_ snippet: @autoclosure @escaping () -> SnippetExpressionType, visible: Bool = true, title: String? = nil, category: Category = .other, matchingSignature: String? = nil) {}
}

@resultBuilder
public struct LibraryContentBuilder {
    public static func buildExpression(_ expression: LibraryItem) -> [LibraryItem] { [expression] }
    public static func buildBlock(_ items: [LibraryItem]...) -> [LibraryItem] { items.flatMap { $0 } }
}

@MainActor @preconcurrency
public protocol LibraryContentProvider {
    associatedtype ModifierContentBase = Any
    @LibraryContentBuilder var views: [LibraryItem] { get }
    @LibraryContentBuilder func modifiers(base: ModifierContentBase) -> [LibraryItem]
}

extension LibraryContentProvider {
    @LibraryContentBuilder public var views: [LibraryItem] { }
    @LibraryContentBuilder public func modifiers(base: ModifierContentBase) -> [LibraryItem] { }
}

/// The menus of a Mac's or an iPad keyboard's: none here.
public struct TextFormattingCommands: Commands {
    public init() {}
    public var body: some Commands { EmptyCommands() }
}
public struct TextEditingCommands: Commands {
    public init() {}
    public var body: some Commands { EmptyCommands() }
}
public struct SidebarCommands: Commands {
    public init() {}
    public var body: some Commands { EmptyCommands() }
}
public struct ToolbarCommands: Commands {
    public init() {}
    public var body: some Commands { EmptyCommands() }
}

extension View {
    /// The menu iOS opens at a bar's title: NOT DRAWN, so what is only in it cannot be reached here.
    nonisolated public func toolbarTitleMenu<C: View>(@ViewBuilder content: () -> C) -> some View { self }
}
