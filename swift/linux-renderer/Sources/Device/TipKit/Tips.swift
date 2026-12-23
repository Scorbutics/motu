// What an app writes of a tip: its rules, its options and its style, read as TipKit's builders read them. No tip
// is shown here (TipView is empty, a popover does not open): none is asked whether it should be.
import Foundation
import SwiftUI

public protocol TipOption: Sendable {}

/// Tips' own settings, events and state.
public enum Tips {
    public struct ConfigurationOption: Sendable {
        public static func displayFrequency(_ displayFrequency: DisplayFrequency) -> ConfigurationOption { ConfigurationOption() }
        public static func datastoreLocation(_ location: DatastoreLocation) -> ConfigurationOption { ConfigurationOption() }
        public static func analyticsReporting(_ enabled: Bool) -> ConfigurationOption { ConfigurationOption() }
        public struct DisplayFrequency: Sendable {
            public static let immediate = DisplayFrequency(), hourly = DisplayFrequency(), daily = DisplayFrequency(), weekly = DisplayFrequency(), monthly = DisplayFrequency()
        }
        public struct DatastoreLocation: Sendable {
            public static let applicationDefault = DatastoreLocation()
            public static func groupContainer(identifier: String) -> DatastoreLocation { DatastoreLocation() }
            public static func url(_ url: URL) -> DatastoreLocation { DatastoreLocation() }
        }
    }
    public static func configure(_ options: [ConfigurationOption] = []) throws {}
    public static func resetDatastore() throws {}
    public static func showAllTipsForTesting() {}
    public static func hideAllTipsForTesting() {}

    /// No tip becomes available here; one an app has done with is invalidated.
    public enum Status: Hashable, Sendable { case pending, available, invalidated(InvalidationReason) }
    public enum InvalidationReason: Hashable, Codable, Sendable { case actionPerformed, displayCountExceeded, displayDurationExceeded, tipClosed }

    public struct EmptyDonation: Codable, Sendable { public init() {} }
    /// Something the app says happened: its donations are not kept.
    public struct Event<DonationInfo: Codable & Sendable>: Identifiable, Sendable {
        public let id: String
        public init(id: String) where DonationInfo == EmptyDonation { self.id = id }
        public init(id: String, donationValue: DonationInfo.Type = DonationInfo.self) { self.id = id }
        public var donations: [Donation] { [] }
        public struct Donation: Sendable { public let date: Date; public let value: DonationInfo }
        public func donate(_ value: DonationInfo) async {}
        public func sendDonation(_ value: DonationInfo, _ completion: (@Sendable () -> Void)? = nil) { completion?() }
        public func donate() async where DonationInfo == EmptyDonation {}
        public func sendDonation(_ completion: (@Sendable () -> Void)? = nil) where DonationInfo == EmptyDonation { completion?() }
    }

    public struct IgnoresDisplayFrequency: TipOption { public init(_ ignoresDisplayFrequency: Bool) {} }
    public struct MaxDisplayCount: TipOption { public init(_ maxDisplayCount: Int) {} }
    public struct MaxDisplayDuration: TipOption { public init(_ maxDisplayDuration: TimeInterval) {} }
}

/// A tip's view, empty: no tip is available.
public struct TipView<Content: Tip>: View {
    public init(_ tip: Content, arrowEdge: Edge? = nil, action: @escaping (Tips.Action) -> Void = { _ in }) {}
    public init(_ tip: (any Tip)?, arrowEdge: Edge? = nil, action: @escaping (Tips.Action) -> Void = { _ in }) where Content == AnyTip {}
    public var body: some View { EmptyView() }
}

extension View {
    public func popoverTip(_ tip: (any Tip)?, arrowEdge: Edge? = nil, action: @escaping (Tips.Action) -> Void = { _ in }) -> some View { self }
    public func tipViewStyle(_ style: some TipViewStyle) -> some View { self }
    public func tipBackground(_ style: some ShapeStyle) -> some View { self }
    public func tipCornerRadius(_ cornerRadius: CGFloat, antialiased: Bool = true) -> some View { self }
    public func tipImageSize(_ size: CGSize) -> some View { self }
}

public protocol Tip: Identifiable, Sendable {
    var id: String { get }
    var title: Text { get }
    var message: Text? { get }
    var image: Image? { get }
    @Tips.ActionBuilder var actions: [Self.Action] { get }
    @Tips.RuleBuilder var rules: [Self.Rule] { get }
    @Tips.OptionsBuilder var options: [any TipOption] { get }
    typealias Action = Tips.Action
    typealias Rule = Tips.Rule
    typealias Event = Tips.Event
    typealias IgnoresDisplayFrequency = Tips.IgnoresDisplayFrequency
    typealias MaxDisplayCount = Tips.MaxDisplayCount
    typealias MaxDisplayDuration = Tips.MaxDisplayDuration
}

@MainActor @preconcurrency public protocol TipViewStyle {
    typealias Configuration = TipViewStyleConfiguration
    associatedtype Body: View
    @ViewBuilder func makeBody(configuration: Self.Configuration) -> Self.Body
}

public struct TipViewStyleConfiguration: @unchecked Sendable {
    public let tip: any Tip
    public var title: Text? { tip.title }
    public var message: Text? { tip.message }
    public var image: Image? { tip.image }
    public var actions: [Tips.Action] { tip.actions }
}

public struct MiniTipViewStyle: TipViewStyle {
    public init() {}
    public func makeBody(configuration: Configuration) -> some View { EmptyView() }
}

extension Tips {
    /// A tip's own state: `@Parameter static var x = false`.
    @propertyWrapper public struct Parameter<Value: Codable & Sendable>: Identifiable, Sendable {
        public let id = UUID().uuidString
        public var wrappedValue: Value
        public var projectedValue: Parameter<Value> { self }
        public init(wrappedValue: Value, _ options: ParameterOption...) { self.wrappedValue = wrappedValue }
    }
    public struct ParameterOption: Sendable { public static let transient = ParameterOption() }

    /// A condition a tip waits for: kept, never asked.
    public struct Rule: Sendable {
        public init<Value>(_ parameter: Parameter<Value>, _ body: @escaping (Value) -> Bool) {}
        public init<Donation>(_ event: Event<Donation>, _ body: @escaping (Event<Donation>) -> Bool) {}
    }

    @resultBuilder public struct RuleBuilder {
        public static func buildBlock(_ parts: [Rule]...) -> [Rule] { parts.flatMap(\.self) }
        public static func buildExpression(_ child: Rule) -> [Rule] { [child] }
        public static func buildExpression(_ child: [Rule]) -> [Rule] { child }
        public static func buildEither(first: [Rule]) -> [Rule] { first }
        public static func buildEither(second: [Rule]) -> [Rule] { second }
        public static func buildOptional(_ component: [Rule]?) -> [Rule] { component ?? [] }
    }

    @resultBuilder public struct OptionsBuilder {
        public static func buildBlock(_ parts: [any TipOption]...) -> [any TipOption] { parts.flatMap(\.self) }
        public static func buildExpression(_ option: any TipOption) -> [any TipOption] { [option] }
        public static func buildExpression(_ options: [any TipOption]) -> [any TipOption] { options }
        public static func buildEither(first: [any TipOption]) -> [any TipOption] { first }
        public static func buildEither(second: [any TipOption]) -> [any TipOption] { second }
        public static func buildOptional(_ component: [any TipOption]?) -> [any TipOption] { component ?? [] }
    }

    public struct Action: Identifiable, @unchecked Sendable {
        public let id: String, index: Int?, handler: () -> Void, label: @Sendable () -> Text
        public init(id: String? = nil, perform handler: @escaping () -> Void = {}, _ label: @escaping @Sendable () -> Text) { self.id = id ?? UUID().uuidString; index = nil; self.handler = handler; self.label = label }
        public init(id: String? = nil, title: some StringProtocol, perform handler: @escaping () -> Void = {}) { let title = String(title); self.init(id: id, perform: handler) { Text(title) } }
    }

    @resultBuilder public struct ActionBuilder {
        public static func buildBlock(_ parts: [Action]...) -> [Action] { parts.flatMap(\.self) }
        public static func buildExpression(_ element: Action) -> [Action] { [element] }
        public static func buildExpression(_ component: [Action]) -> [Action] { component }
        public static func buildArray(_ components: [[Action]]) -> [Action] { components.flatMap(\.self) }
        public static func buildEither(first component: [Action]) -> [Action] { component }
        public static func buildEither(second component: [Action]) -> [Action] { component }
        public static func buildOptional(_ component: [Action]?) -> [Action] { component ?? [] }
    }
}

extension Tip {
    public var id: String { "\(Self.self)" }
    public var message: Text? { nil }
    public var image: Image? { nil }
    public var actions: [Action] { [] }
    public var rules: [Rule] { [] }
    public var options: [any TipOption] { [] }
    public var status: Tips.Status { InvalidatedTips.shared.reason(id).map { .invalidated($0) } ?? .pending }
    public var shouldDisplay: Bool { false }
    public func invalidate(reason: Tips.InvalidationReason) { InvalidatedTips.shared.add(id, reason) }
}

private final class InvalidatedTips: @unchecked Sendable {
    static let shared = InvalidatedTips()
    private let lock = NSLock()
    private var reasons: [String: Tips.InvalidationReason] = [:]
    func reason(_ id: String) -> Tips.InvalidationReason? { lock.withLock { reasons[id] } }
    func add(_ id: String, _ reason: Tips.InvalidationReason) { lock.withLock { reasons[id] = reason } }
}

/// A tip of any kind.
public struct AnyTip: Tip, @unchecked Sendable {
    private let tip: any Tip
    public init(_ tip: some Tip) { self.tip = tip }
    public init(erasing tip: some Tip) { self.tip = tip }
    public var id: String { tip.id }
    public var title: Text { tip.title }
    public var message: Text? { tip.message }
    public var image: Image? { tip.image }
    public var actions: [Tips.Action] { tip.actions }
    public var rules: [Tips.Rule] { tip.rules }
    public var options: [any TipOption] { tip.options }
}
