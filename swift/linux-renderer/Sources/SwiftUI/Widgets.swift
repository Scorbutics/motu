// The widgets an app declares, as SwiftUI declares them: their names and types. A device's home screen shows
// them, and there is none here: nothing asks a widget for its body.
import OpenSwiftUI

@MainActor @preconcurrency public protocol WidgetConfiguration {
    associatedtype Body: WidgetConfiguration
    var body: Body { get }
}
extension Never: WidgetConfiguration {}

/// A configuration a framework makes (WidgetKit's, ActivityKit's): it has no body of its own.
public protocol PrimitiveWidgetConfiguration: WidgetConfiguration where Body == Never {}
extension PrimitiveWidgetConfiguration { public var body: Never { fatalError("a primitive widget configuration has no body") } }

@MainActor @preconcurrency public protocol Widget {
    associatedtype Body: WidgetConfiguration
    init()
    var body: Body { get }
}

@MainActor @preconcurrency public protocol WidgetBundle {
    associatedtype Body: Widget
    init()
    @WidgetBundleBuilder var body: Body { get }
}

@MainActor @preconcurrency public struct EmptyWidget: Widget {
    public init() {}
    public var body: some WidgetConfiguration { EmptyWidgetConfiguration() }
}
@MainActor @preconcurrency public struct EmptyWidgetConfiguration: PrimitiveWidgetConfiguration { public init() {} }

@resultBuilder public struct WidgetBundleBuilder {
    public static func buildBlock() -> some Widget { EmptyWidget() }
    public static func buildBlock<each Content: Widget>(_ content: repeat each Content) -> some Widget { EmptyWidget() }
    public static func buildExpression<Content: Widget>(_ content: Content) -> Content { content }
    public static func buildOptional(_ widget: (any Widget)?) -> some Widget { EmptyWidget() }
    public static func buildLimitedAvailability(_ widget: some Widget) -> some Widget { EmptyWidget() }
}
extension Optional: Widget where Wrapped: Widget {
    public init() { self = nil }
    public var body: some WidgetConfiguration { EmptyWidgetConfiguration() }
}
