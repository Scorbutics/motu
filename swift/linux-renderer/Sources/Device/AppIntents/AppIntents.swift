// App Intents, by hand: what an app declares for Shortcuts, Siri and Spotlight, and runs itself. There is no
// Shortcuts app here to run an intent, so a shortcut is registered nowhere and a question asked of the person
// (a missing value, a confirmation) is refused, as when they dismiss it. What an app does with its own intents
// is real: a parameter holds its value, a dependency is the one the app added, `perform()` runs.
// Declared from the framework's public interface; the bodies are motu's (MIT).
@_exported import AppleAdditions
import AppleStubs
import CoreLocation
import CoreSpotlight
import Foundation
import SwiftUI
import UniformTypeIdentifiers

// MARK: - Values

public protocol PersistentlyIdentifiable { static var persistentIdentifier: String { get } }
extension PersistentlyIdentifiable { public static var persistentIdentifier: String { String(describing: Self.self) } }

/// What a parameter or a result can hold.
public protocol _IntentValue {
    associatedtype ValueType: _IntentValue = Self
    associatedtype UnwrappedType: _IntentValue = Self
}
extension Never: _IntentValue {}
extension Bool: _IntentValue {}
extension Int: _IntentValue {}
extension Double: _IntentValue {}
extension String: _IntentValue {}
extension AttributedString: _IntentValue {}
extension Date: _IntentValue {}
extension DateComponents: _IntentValue {}
extension Decimal: _IntentValue {}
extension Duration: _IntentValue {}
extension URL: _IntentValue {}
extension Measurement: _IntentValue {}
extension CLPlacemark: _IntentValue { public typealias ValueType = CLPlacemark; public typealias UnwrappedType = CLPlacemark }
extension Optional: _IntentValue where Wrapped: _IntentValue { public typealias ValueType = Wrapped.ValueType; public typealias UnwrappedType = Wrapped }
extension Array: _IntentValue where Element: _IntentValue { public typealias ValueType = Element.ValueType; public typealias UnwrappedType = [Element] }
extension Set: _IntentValue where Element: _IntentValue { public typealias ValueType = Element.ValueType; public typealias UnwrappedType = Set<Element> }

public struct IntentFile: Sendable, Hashable, _IntentValue {
    public var filename: String, type: UTType?, fileURL: URL?, removedOnCompletion = false
    let bytes: Data?
    public var data: Data { bytes ?? fileURL.flatMap { try? Data(contentsOf: $0) } ?? Data() }
    public init(data: Data, filename: String, type: UTType? = nil) { bytes = data; self.filename = filename; self.type = type }
    public init(fileURL: URL, filename: String? = nil, type: UTType? = nil) { bytes = nil; self.fileURL = fileURL; self.filename = filename ?? fileURL.lastPathComponent; self.type = type }
    public static func == (a: Self, b: Self) -> Bool { a.filename == b.filename && a.fileURL == b.fileURL && a.bytes == b.bytes }
    public func hash(into hasher: inout Hasher) { hasher.combine(filename); hasher.combine(fileURL) }
}

public struct IntentPerson: Sendable, Hashable, _IntentValue {
    public var name: String
    public init(name: String) { self.name = name }
}
public struct IntentCurrencyAmount: Sendable, Hashable, _IntentValue {
    public var amount: Decimal, currencyCode: String
    public init(amount: Decimal, currencyCode: String) { self.amount = amount; self.currencyCode = currencyCode }
}
public struct IntentPaymentMethod: Sendable, Hashable, _IntentValue {
    public init() {}
}

// MARK: - How things are shown

public struct IntentDialog: ExpressibleByStringInterpolation, Sendable {
    public let full: LocalizedStringResource, supporting: LocalizedStringResource?
    public init(_ dialog: LocalizedStringResource) { full = dialog; supporting = nil }
    public init(full: LocalizedStringResource, supporting: LocalizedStringResource) { self.full = full; self.supporting = supporting }
    // With a symbol beside it, on iOS.
    public init(_ dialog: LocalizedStringResource, systemImageName: String) { self.init(dialog) }
    public init(full: LocalizedStringResource, systemImageName: String) { self.init(full) }
    public init(full: LocalizedStringResource, supporting: LocalizedStringResource, systemImageName: String) { self.init(full: full, supporting: supporting) }
    public init(stringLiteral value: String) { self.init(LocalizedStringResource(stringLiteral: value)) }
    public init(stringInterpolation: String.LocalizationValue.StringInterpolation) { self.init(LocalizedStringResource(stringInterpolation: stringInterpolation)) }
}

public struct IntentDescription: ExpressibleByStringLiteral, Sendable {
    public let descriptionText: LocalizedStringResource, categoryName: LocalizedStringResource?, searchKeywords: [LocalizedStringResource], resultValueName: LocalizedStringResource?
    public init(_ descriptionText: LocalizedStringResource, categoryName: LocalizedStringResource? = nil, searchKeywords: [LocalizedStringResource] = [], resultValueName: LocalizedStringResource? = nil) {
        self.descriptionText = descriptionText; self.categoryName = categoryName; self.searchKeywords = searchKeywords; self.resultValueName = resultValueName
    }
    public init(stringLiteral value: String) { self.init(LocalizedStringResource(stringLiteral: value)) }
}

public struct TypeDisplayRepresentation: ExpressibleByStringInterpolation, Sendable {
    public var name: LocalizedStringResource, numericFormat: LocalizedStringResource?, synonyms: [LocalizedStringResource]
    public init(name: LocalizedStringResource, numericFormat: LocalizedStringResource? = nil, synonyms: [LocalizedStringResource] = []) { self.name = name; self.numericFormat = numericFormat; self.synonyms = synonyms }
    public init(stringLiteral value: String) { self.init(name: LocalizedStringResource(stringLiteral: value)) }
    public init(stringInterpolation: String.LocalizationValue.StringInterpolation) { self.init(name: LocalizedStringResource(stringInterpolation: stringInterpolation)) }
}

public struct DisplayRepresentation: ExpressibleByStringInterpolation, Equatable, Sendable {
    public struct Image: Equatable, Sendable {
        public enum DisplayStyle: Hashable, Sendable { case `default`, circular }
        enum Source: Equatable, Sendable { case system(String), named(String), url(URL), data(Data) }
        let source: Source
        public var displayStyle: DisplayStyle = .default
        public init(systemName: String, isTemplate: Bool? = nil, displayStyle: DisplayStyle = .default) { source = .system(systemName); self.displayStyle = displayStyle }
        public init(named name: String, isTemplate: Bool? = nil, displayStyle: DisplayStyle = .default) { source = .named(name); self.displayStyle = displayStyle }
        public init(url: URL, isTemplate: Bool? = nil, displayStyle: DisplayStyle = .default) { source = .url(url); self.displayStyle = displayStyle }
        public init(url: URL, width: Double, height: Double, isTemplate: Bool? = nil, displayStyle: DisplayStyle = .default) { source = .url(url); self.displayStyle = displayStyle }
        public init(data: Data, isTemplate: Bool? = nil, displayStyle: DisplayStyle = .default) { source = .data(data); self.displayStyle = displayStyle }
    }
    public var title: LocalizedStringResource, subtitle: LocalizedStringResource?, image: Image?, synonyms: [LocalizedStringResource]
    public init(title: LocalizedStringResource, subtitle: LocalizedStringResource? = nil, image: Image? = nil, synonyms: [LocalizedStringResource] = []) { self.title = title; self.subtitle = subtitle; self.image = image; self.synonyms = synonyms }
    public init(stringLiteral value: String) { self.init(title: LocalizedStringResource(stringLiteral: value)) }
    public init(stringInterpolation: String.LocalizationValue.StringInterpolation) { self.init(title: LocalizedStringResource(stringInterpolation: stringInterpolation)) }
}

public protocol TypeDisplayRepresentable { static var typeDisplayRepresentation: TypeDisplayRepresentation { get } }
public protocol InstanceDisplayRepresentable: CustomLocalizedStringResourceConvertible { var displayRepresentation: DisplayRepresentation { get } }
extension InstanceDisplayRepresentable { public var localizedStringResource: LocalizedStringResource { displayRepresentation.title } }
public protocol CaseDisplayRepresentable: CustomLocalizedStringResourceConvertible, CaseIterable, Hashable { static var caseDisplayRepresentations: [Self: DisplayRepresentation] { get } }
extension CaseDisplayRepresentable { public var localizedStringResource: LocalizedStringResource { Self.caseDisplayRepresentations[self]?.title ?? LocalizedStringResource(stringLiteral: String(describing: self)) } }
public protocol DisplayRepresentable: InstanceDisplayRepresentable, TypeDisplayRepresentable {}
public protocol StaticDisplayRepresentable: CaseDisplayRepresentable, TypeDisplayRepresentable {}

public protocol AppValue: PersistentlyIdentifiable, TypeDisplayRepresentable, _IntentValue, Sendable {}
public protocol AppEnum: AppValue, StaticDisplayRepresentable, RawRepresentable where RawValue: LosslessStringConvertible {}

// MARK: - Entities and their queries

public protocol EntityIdentifierConvertible {
    var entityIdentifierString: String { get }
    static func entityIdentifier(for entityIdentifierString: String) -> Self?
}
extension EntityIdentifierConvertible where Self: LosslessStringConvertible {
    public var entityIdentifierString: String { description }
    public static func entityIdentifier(for entityIdentifierString: String) -> Self? { Self(entityIdentifierString) }
}
extension String: EntityIdentifierConvertible {}
extension Int: EntityIdentifierConvertible {}
extension UUID: EntityIdentifierConvertible {
    public var entityIdentifierString: String { uuidString }
    public static func entityIdentifier(for entityIdentifierString: String) -> UUID? { UUID(uuidString: entityIdentifierString) }
}

public protocol AppEntity: AppValue, DisplayRepresentable, Identifiable where ID: EntityIdentifierConvertible, ID: Sendable {
    associatedtype DefaultQuery: EntityQuery where DefaultQuery.Entity == Self
    static var defaultQuery: DefaultQuery { get }
}
extension AppEntity { public typealias Property = EntityProperty }
public protocol IndexedEntity: AppEntity { var attributeSet: CSSearchableItemAttributeSet { get } }
extension IndexedEntity { public var attributeSet: CSSearchableItemAttributeSet { CSSearchableItemAttributeSet() } }
public protocol UniqueAppEntity: AppEntity {}

@propertyWrapper public final class EntityProperty<Value: _IntentValue>: @unchecked Sendable {
    private var value: Value?
    public let title: LocalizedStringResource?
    public init() { title = nil }
    public init(title: LocalizedStringResource) { self.title = title }
    public init(wrappedValue: Value) { value = wrappedValue; title = nil }
    public init(wrappedValue: Value, title: LocalizedStringResource) { value = wrappedValue; self.title = title }
    public var wrappedValue: Value {
        get { if let value { return value }; if let none = Stub.empty(Value.self) { return none }; preconditionFailure("An entity's property was read before it was given a value") }
        set { value = newValue }
    }
    public var projectedValue: EntityProperty<Value> { self }
}

public protocol _SupportsAppDependencies {}
extension _SupportsAppDependencies { public typealias Dependency = AppDependency }

public protocol DynamicOptionsProvider: _SupportsAppDependencies {
    associatedtype Result = [Any]
    associatedtype DefaultValue = Never
    func results() async throws -> Result
    func defaultResult() async -> DefaultValue?
}
extension DynamicOptionsProvider { public func defaultResult() async -> DefaultValue? { nil } }

public protocol EntityQuery: DynamicOptionsProvider, PersistentlyIdentifiable, Sendable {
    associatedtype Entity: AppEntity
    associatedtype Result = [Entity]
    associatedtype DefaultValue = Entity
    func entities(for identifiers: [Entity.ID]) async throws -> [Entity]
    func suggestedEntities() async throws -> Result
    init()
}
extension EntityQuery {
    public func results() async throws -> Result { try await suggestedEntities() }
}
extension EntityQuery where Result == [Entity] { public func suggestedEntities() async throws -> [Entity] { [] } }
public protocol EntityStringQuery: EntityQuery { func entities(matching string: String) async throws -> Result }
public protocol EnumerableEntityQuery: EntityQuery { func allEntities() async throws -> [Entity] }
extension EnumerableEntityQuery {
    public func entities(for identifiers: [Entity.ID]) async throws -> [Entity] { try await allEntities().filter { identifiers.contains($0.id) } }
}
extension EnumerableEntityQuery where Result == [Entity] { public func suggestedEntities() async throws -> [Entity] { try await allEntities() } }

/// Options in sections.
public struct IntentItem<Value: _IntentValue> {
    public let value: Value, title: LocalizedStringResource?, subtitle: LocalizedStringResource?, image: DisplayRepresentation.Image?
    public init(_ value: Value) { self.value = value; title = nil; subtitle = nil; image = nil }
    public init(_ value: Value, title: LocalizedStringResource, subtitle: LocalizedStringResource? = nil, image: DisplayRepresentation.Image? = nil) { self.value = value; self.title = title; self.subtitle = subtitle; self.image = image }
    @resultBuilder public enum Builder {
        public static func buildExpression(_ item: IntentItem<Value>) -> [IntentItem<Value>] { [item] }
        public static func buildExpression(_ value: Value) -> [IntentItem<Value>] { [IntentItem(value)] }
        public static func buildBlock(_ items: [IntentItem<Value>]...) -> [IntentItem<Value>] { items.flatMap { $0 } }
        public static func buildArray(_ items: [[IntentItem<Value>]]) -> [IntentItem<Value>] { items.flatMap { $0 } }
        public static func buildOptional(_ items: [IntentItem<Value>]?) -> [IntentItem<Value>] { items ?? [] }
        public static func buildEither(first: [IntentItem<Value>]) -> [IntentItem<Value>] { first }
        public static func buildEither(second: [IntentItem<Value>]) -> [IntentItem<Value>] { second }
    }
}
public struct IntentItemSection<Result: _IntentValue> {
    public let title: LocalizedStringResource?, items: [IntentItem<Result>]
    public init(items: [Result]) { title = nil; self.items = items.map { IntentItem($0) } }
    public init(items: [IntentItem<Result>]) { title = nil; self.items = items }
    public init(_ title: LocalizedStringResource, items: [Result]) { self.title = title; self.items = items.map { IntentItem($0) } }
    public init(_ title: LocalizedStringResource, items: [IntentItem<Result>]) { self.title = title; self.items = items }
    public init(_ title: LocalizedStringResource? = nil, @IntentItem<Result>.Builder itemsBuilder: () -> [IntentItem<Result>]) { self.title = title; items = itemsBuilder() }
    @resultBuilder public enum Builder {
        public static func buildExpression(_ section: IntentItemSection<Result>) -> [IntentItemSection<Result>] { [section] }
        public static func buildBlock(_ sections: [IntentItemSection<Result>]...) -> [IntentItemSection<Result>] { sections.flatMap { $0 } }
        public static func buildArray(_ sections: [[IntentItemSection<Result>]]) -> [IntentItemSection<Result>] { sections.flatMap { $0 } }
        public static func buildOptional(_ sections: [IntentItemSection<Result>]?) -> [IntentItemSection<Result>] { sections ?? [] }
    }
}
public struct IntentItemCollection<Result: _IntentValue> {
    public let sections: [IntentItemSection<Result>], promptLabel: LocalizedStringResource?, usesIndexedCollation: Bool
    public static var empty: Self { Self(sections: []) }
    public init(items: [Result]) { self.init(sections: [IntentItemSection(items: items)]) }
    public init(promptLabel: LocalizedStringResource? = nil, usesIndexedCollation: Bool = false, sections: [IntentItemSection<Result>]) { self.sections = sections; self.promptLabel = promptLabel; self.usesIndexedCollation = usesIndexedCollation }
    public init(promptLabel: LocalizedStringResource? = nil, usesIndexedCollation: Bool = false, @IntentItemSection<Result>.Builder sectionsBuilder: () -> [IntentItemSection<Result>]) { self.init(promptLabel: promptLabel, usesIndexedCollation: usesIndexedCollation, sections: sectionsBuilder()) }
}
public typealias ItemCollection = IntentItemCollection
public typealias ItemSection = IntentItemSection

// MARK: - Intents

public enum IntentAuthenticationPolicy: Hashable, Sendable { case alwaysAllowed, requiresAuthentication, requiresLocalDeviceAuthentication }

public struct IntentModes: OptionSet, Sendable {
    public let rawValue: Int
    public init(rawValue: Int) { self.rawValue = rawValue }
    public static let background = Self(rawValue: 1), foreground = Self(rawValue: 2)
}

public protocol AppIntent: PersistentlyIdentifiable, _SupportsAppDependencies, Sendable {
    associatedtype PerformResult: IntentResult
    associatedtype SummaryContent: ParameterSummary
    static var title: LocalizedStringResource { get }
    static var description: IntentDescription? { get }
    static var openAppWhenRun: Bool { get }
    static var authenticationPolicy: IntentAuthenticationPolicy { get }
    static var isDiscoverable: Bool { get }
    @ParameterSummaryBuilder<Self> static var parameterSummary: SummaryContent { get }
    func perform() async throws -> PerformResult
    init()
}
extension AppIntent {
    public typealias Parameter = IntentParameter
    public typealias ParameterDependency = IntentParameterDependency
    public typealias Summary = IntentParameterSummary<Self>
    public typealias When = ParameterSummaryWhenCondition
    public typealias Switch<Value: _IntentValue, CaseCondition: _ParameterSummarySwitchCase> = ParameterSummarySwitchCondition<Self, Value, CaseCondition>
    public typealias Case = ParameterSummaryCaseCondition
    public typealias DefaultCase = ParameterSummaryDefaultCaseCondition
    public static var description: IntentDescription? { nil }
    public static var openAppWhenRun: Bool { false }
    public static var authenticationPolicy: IntentAuthenticationPolicy { .alwaysAllowed }
    public static var isDiscoverable: Bool { true }
    public static var parameterSummary: some ParameterSummary { IntentParameterSummary<Self>() }

    /// Told to the system's suggestions on iOS; there are none here.
    @discardableResult public func donate() async throws -> IntentDonationIdentifier { IntentDonationIdentifier() }
    @discardableResult public func donate<R: IntentResult>(result: R) async throws -> IntentDonationIdentifier { IntentDonationIdentifier() }

    public func requestConfirmation() async throws { throw AppIntentError.Unrecoverable.refused }
    public func requestConfirmation(conditions: ConfirmationConditions = [], actionName: ConfirmationActionName = .`continue`, dialog: IntentDialog) async throws { throw AppIntentError.Unrecoverable.refused }
    public func requestConfirmation<R: IntentResult>(result: R, confirmationActionName: ConfirmationActionName = .`continue`, showPrompt: Bool = true) async throws { throw AppIntentError.Unrecoverable.refused }
    public func requestChoice<Option>(between options: [Option], dialog: IntentDialog? = nil) async throws -> Option { throw AppIntentError.Unrecoverable.refused }

    /// Runs it, as Shortcuts would.
    @discardableResult public func callAsFunction(donate: Bool) async throws -> PerformResult { try await perform() }
}

public struct IntentDonationIdentifier: Hashable, Sendable { let id = UUID() }

extension Never: AppIntent {
    public typealias PerformResult = IntentResultContainer<Never, Never, Never, Never>
    public typealias SummaryContent = Never
    public static var title: LocalizedStringResource { "" }
    public static var parameterSummary: Never { fatalError("Never has no summary") }
    public init() { fatalError("Never is not made") }
    public func perform() async throws -> IntentResultContainer<Never, Never, Never, Never> { fatalError("Never does not run") }
}
extension Never: ParameterSummary { public typealias Intent = Never }

public protocol SystemIntent: AppIntent {}
public protocol OpenIntent: SystemIntent { associatedtype Value: _IntentValue; var target: Value { get set } }
public protocol LiveActivityIntent: SystemIntent {}
public protocol LiveActivityStartingIntent: LiveActivityIntent {}
public protocol AudioPlaybackIntent: SystemIntent {}
public protocol AudioRecordingIntent: SystemIntent {}
public protocol AudioStartingIntent: SystemIntent {}
public protocol CameraCaptureIntent: SystemIntent {}
public protocol DeleteIntent: SystemIntent {}
public protocol SetFocusFilterIntent: SystemIntent, InstanceDisplayRepresentable {}
extension SetFocusFilterIntent { public static var current: Self { get async throws { Self() } } }
public protocol SetValueIntent: SystemIntent { associatedtype ValueType: _IntentValue; var value: ValueType { get set } }
public protocol ProgressReportingIntent: AppIntent {}
extension ProgressReportingIntent { public var progress: Progress { Progress(totalUnitCount: 1) } }
public protocol PredictableIntent: AppIntent {}
public protocol CustomIntentMigratedAppIntent: AppIntent { static var intentClassName: String { get } }
extension CustomIntentMigratedAppIntent { public static var persistentIdentifier: String { intentClassName } }
public protocol WidgetConfigurationIntent: SystemIntent {}
public protocol ControlConfigurationIntent: SystemIntent {}
extension WidgetConfigurationIntent { public func perform() async throws -> some IntentResult { IntentResultContainer<Never, Never, Never, Never>() } }
extension ControlConfigurationIntent { public func perform() async throws -> some IntentResult { IntentResultContainer<Never, Never, Never, Never>() } }
/// An intent that asks to go on in the app: it is in the app already.
public protocol ForegroundContinuableIntent: AppIntent {}
extension ForegroundContinuableIntent {
    public func needsToContinueInForegroundError(_ dialog: IntentDialog? = nil, continuation: (@Sendable @MainActor () -> Void)? = nil) -> AppIntentError { AppIntentError(dialog) }
    @MainActor public func requestToContinueInForeground<R>(_ dialog: IntentDialog? = nil, continuation: @Sendable @MainActor () throws -> R) async throws -> R { try continuation() }
    public func requestToContinueInForeground(_ dialog: IntentDialog? = nil) async throws {}
}
public struct OpenURLIntent: SystemIntent {
    public static let title: LocalizedStringResource = "Open URL"
    @Parameter(title: "URL") public var url: URL
    public init() {}
    public init(_ url: URL) { self.url = url }
    public func perform() async throws -> some IntentResult { IntentResultContainer<Never, Never, Never, Never>() }
}

public struct ConfirmationConditions: OptionSet, Sendable { public let rawValue: Int; public init(rawValue: Int) { self.rawValue = rawValue } }
public struct ConfirmationActionName: Sendable {
    let name: String
    public static let add = Self(name: "Add"), addData = Self(name: "Add"), book = Self(name: "Book"), buy = Self(name: "Buy"), call = Self(name: "Call"), checkIn = Self(name: "Check In"), `continue` = Self(name: "Continue"), create = Self(name: "Create"), `do` = Self(name: "Do"), download = Self(name: "Download"), filter = Self(name: "Filter"), find = Self(name: "Find"), get = Self(name: "Get"), go = Self(name: "Go"), log = Self(name: "Log"), open = Self(name: "Open"), order = Self(name: "Order"), pay = Self(name: "Pay"), play = Self(name: "Play"), playSound = Self(name: "Play Sound"), post = Self(name: "Post"), request = Self(name: "Request"), run = Self(name: "Run"), search = Self(name: "Search"), send = Self(name: "Send"), set = Self(name: "Set"), share = Self(name: "Share"), start = Self(name: "Start"), startNavigation = Self(name: "Go"), toggle = Self(name: "Toggle"), turnOff = Self(name: "Turn Off"), turnOn = Self(name: "Turn On"), view = Self(name: "View")
    public static func custom(acceptLabel: LocalizedStringResource, acceptAlternatives: [LocalizedStringResource], denyLabel: LocalizedStringResource, denyAlternatives: [LocalizedStringResource], destructive: Bool) -> Self { Self(name: String(localized: acceptLabel)) }
}

public struct AppIntentError: Error, CustomLocalizedStringResourceConvertible {
    let dialog: IntentDialog?
    init(_ dialog: IntentDialog?) { self.dialog = dialog }
    public var localizedStringResource: LocalizedStringResource { dialog?.full ?? "" }
    public enum Unrecoverable: Error { case entityNotFound, featureCurrentlyRestricted, unknown, refused }
    public enum UserActionRequired: Error { case accountSetup, confirmation, signin, subscriptionRequired, unsupportedOnDevice, restartRequired }
    public enum PermissionRequired: Error { case bluetooth, camera, contacts, health, homeKit, location, microphone, photos }
    public static func restartPerform(_ dialog: IntentDialog? = nil) -> AppIntentError { AppIntentError(dialog) }
}

// MARK: - Results

public protocol IntentResult: Sendable {
    associatedtype Value: _IntentValue = Never
    associatedtype Snippet = Never
    associatedtype Dialog = Never
    associatedtype OpensAppIntent: AppIntent = Never
    var value: Value? { get }
}
extension IntentResult { public var value: Value? { nil } }
extension Never: IntentResult { public typealias Value = Never }
public protocol ReturnsValue<Value>: IntentResult {}
public protocol OpensIntent<OpensAppIntent>: IntentResult {}
public protocol ProvidesDialog: IntentResult where Dialog == IntentDialog {}
public struct _SnippetViewContainer {}
public protocol ShowsSnippetView: IntentResult where Snippet == _SnippetViewContainer {}

public struct IntentResultContainer<Value: _IntentValue, OpensAppIntent: AppIntent, Snippet, Dialog>: IntentResult, @unchecked Sendable {
    public var value: Value?, dialog: IntentDialog?, opensIntent: OpensAppIntent?, activityIdentifier: String?
    /// The view a result shows (a SwiftUI view).
    public var _snippet: Any?
    public init(value: Value? = nil, dialog: IntentDialog? = nil, opensIntent: OpensAppIntent? = nil, _snippet: Any? = nil) { self.value = value; self.dialog = dialog; self.opensIntent = opensIntent; self._snippet = _snippet }
}
extension IntentResultContainer: ReturnsValue, OpensIntent {}
extension IntentResultContainer: ProvidesDialog where Dialog == IntentDialog {}
extension IntentResultContainer: ShowsSnippetView where Snippet == _SnippetViewContainer {}

extension IntentResult {
    public static func result() -> Self where Self == IntentResultContainer<Never, Never, Never, Never> { Self() }
    public static func result<V: _IntentValue>(value: V) -> Self where Self == IntentResultContainer<V, Never, Never, Never> { Self(value: value) }
    public static func result(dialog: IntentDialog) -> Self where Self == IntentResultContainer<Never, Never, Never, IntentDialog> { Self(dialog: dialog) }
    public static func result<V: _IntentValue>(value: V, dialog: IntentDialog) -> Self where Self == IntentResultContainer<V, Never, Never, IntentDialog> { Self(value: value, dialog: dialog) }
    public static func result<I: AppIntent>(opensIntent: I) -> Self where Self == IntentResultContainer<Never, I, Never, Never> { Self(opensIntent: opensIntent) }
    public static func result<I: AppIntent>(opensIntent: I, dialog: IntentDialog) -> Self where Self == IntentResultContainer<Never, I, Never, IntentDialog> { Self(dialog: dialog, opensIntent: opensIntent) }
    public static func result<V: _IntentValue, I: AppIntent>(value: V, opensIntent: I) -> Self where Self == IntentResultContainer<V, I, Never, Never> { Self(value: value, opensIntent: opensIntent) }
    public static func result<V: _IntentValue, I: AppIntent>(value: V, opensIntent: I, dialog: IntentDialog) -> Self where Self == IntentResultContainer<V, I, Never, IntentDialog> { Self(value: value, dialog: dialog, opensIntent: opensIntent) }
    // With a snippet (a SwiftUI view, or a builder of one): kept, shown nowhere.
    public static func result<Content: View>(view: Content) -> Self where Self == IntentResultContainer<Never, Never, _SnippetViewContainer, Never> { Self(_snippet: view) }
    public static func result<Content: View>(@ViewBuilder content: () -> Content) -> Self where Self == IntentResultContainer<Never, Never, _SnippetViewContainer, Never> { Self(_snippet: content()) }
    public static func result<Content: View>(dialog: IntentDialog, view: Content) -> Self where Self == IntentResultContainer<Never, Never, _SnippetViewContainer, IntentDialog> { Self(dialog: dialog, _snippet: view) }
    public static func result<Content: View>(dialog: IntentDialog, @ViewBuilder content: () -> Content) -> Self where Self == IntentResultContainer<Never, Never, _SnippetViewContainer, IntentDialog> { Self(dialog: dialog, _snippet: content()) }
    public static func result<V: _IntentValue, Content: View>(value: V, view: Content) -> Self where Self == IntentResultContainer<V, Never, _SnippetViewContainer, Never> { Self(value: value, _snippet: view) }
    public static func result<V: _IntentValue, Content: View>(value: V, @ViewBuilder content: () -> Content) -> Self where Self == IntentResultContainer<V, Never, _SnippetViewContainer, Never> { Self(value: value, _snippet: content()) }
    public static func result<V: _IntentValue, Content: View>(value: V, dialog: IntentDialog, view: Content) -> Self where Self == IntentResultContainer<V, Never, _SnippetViewContainer, IntentDialog> { Self(value: value, dialog: dialog, _snippet: view) }
    public static func result<V: _IntentValue, Content: View>(value: V, dialog: IntentDialog, @ViewBuilder content: () -> Content) -> Self where Self == IntentResultContainer<V, Never, _SnippetViewContainer, IntentDialog> { Self(value: value, dialog: dialog, _snippet: content()) }
}

// MARK: - Parameters

public struct IntentCollectionSize: ExpressibleByIntegerLiteral, Sendable {
    let min: Int?, max: Int?
    public init(min: Int, max: Int) { self.min = min; self.max = max }
    public init(integerLiteral value: Int) { min = value; max = value }
    public init(exactly n: Int) { self.init(integerLiteral: n) }
}
public enum InputConnectionBehavior: Hashable, Sendable { case `default`, never, connectToPreviousIntentResult }
extension String { public struct IntentInputOptions: Sendable {
    public init(keyboardType: Any? = nil, capitalizationType: Any? = nil, multiline: Bool = false, autocorrect: Bool = true, smartQuotes: Bool = true, smartDashes: Bool = true) {}
} }

@propertyWrapper public final class IntentParameter<Value: _IntentValue>: @unchecked Sendable {
    public enum DateKind: Sendable { case date, time, dateTime }
    public enum ControlStyle: Sendable { case field, stepper, slider }
    public enum DisplayName: Sendable { case `true`, `false` }
    public struct BoolDisplayName: Sendable { public init(true: LocalizedStringResource, false: LocalizedStringResource) {} }

    public let title: LocalizedStringResource, description: LocalizedStringResource?, defaultValue: Value.UnwrappedType?
    private let lock = NSLock()
    private var value: Value?

    private init(_ title: LocalizedStringResource?, _ description: LocalizedStringResource?, _ fallback: Value.UnwrappedType?) {
        self.title = title ?? ""; self.description = description; defaultValue = fallback
        value = fallback as? Value
    }
    public convenience init() { self.init(nil, nil, nil) }
    public convenience init(title: LocalizedStringResource, description: LocalizedStringResource? = nil, default defaultValue: Value.UnwrappedType? = nil, requestValueDialog: IntentDialog? = nil, requestDisambiguationDialog: IntentDialog? = nil, inputConnectionBehavior: InputConnectionBehavior = .default) { self.init(title, description, defaultValue) }
    public convenience init(description: LocalizedStringResource, default defaultValue: Value.UnwrappedType? = nil, requestValueDialog: IntentDialog? = nil) { self.init(nil, description, defaultValue) }
    public convenience init(title: LocalizedStringResource, description: LocalizedStringResource? = nil, default defaultValue: Value.UnwrappedType? = nil, requestValueDialog: IntentDialog? = nil, inputConnectionBehavior: InputConnectionBehavior = .default, optionsProvider: some DynamicOptionsProvider) { self.init(title, description, defaultValue) }
    public convenience init(title: LocalizedStringResource, description: LocalizedStringResource? = nil, default defaultValue: Value.UnwrappedType? = nil, size: IntentCollectionSize, requestValueDialog: IntentDialog? = nil, inputConnectionBehavior: InputConnectionBehavior = .default) { self.init(title, description, defaultValue) }
    public convenience init(title: LocalizedStringResource, description: LocalizedStringResource? = nil, default defaultValue: Value.UnwrappedType? = nil, controlStyle: ControlStyle = .field, inclusiveRange: (lowerBound: Value.UnwrappedType, upperBound: Value.UnwrappedType), requestValueDialog: IntentDialog? = nil, inputConnectionBehavior: InputConnectionBehavior = .default) { self.init(title, description, defaultValue) }
    public convenience init(title: LocalizedStringResource, description: LocalizedStringResource? = nil, default defaultValue: Value.UnwrappedType? = nil, controlStyle: ControlStyle, requestValueDialog: IntentDialog? = nil, inputConnectionBehavior: InputConnectionBehavior = .default) { self.init(title, description, defaultValue) }
    public convenience init(title: LocalizedStringResource, description: LocalizedStringResource? = nil, kind: DateKind, requestValueDialog: IntentDialog? = nil, inputConnectionBehavior: InputConnectionBehavior = .default) { self.init(title, description, nil) }
    public convenience init(title: LocalizedStringResource, description: LocalizedStringResource? = nil, default defaultValue: Value.UnwrappedType? = nil, displayName: BoolDisplayName, requestValueDialog: IntentDialog? = nil, inputConnectionBehavior: InputConnectionBehavior = .default) { self.init(title, description, defaultValue) }
    public convenience init(title: LocalizedStringResource, description: LocalizedStringResource? = nil, default defaultValue: Value.UnwrappedType? = nil, inputOptions: String.IntentInputOptions, requestValueDialog: IntentDialog? = nil, inputConnectionBehavior: InputConnectionBehavior = .default) { self.init(title, description, defaultValue) }
    public convenience init(title: LocalizedStringResource, description: LocalizedStringResource? = nil, supportedContentTypes: [UTType], requestValueDialog: IntentDialog? = nil, inputConnectionBehavior: InputConnectionBehavior = .default) { self.init(title, description, nil) }
    public convenience init(title: LocalizedStringResource, description: LocalizedStringResource? = nil, default defaultValue: Value.UnwrappedType? = nil, requestValueDialog: IntentDialog? = nil, inputConnectionBehavior: InputConnectionBehavior = .default, query: some EntityQuery) { self.init(title, description, defaultValue) }

    public var isOptional: Bool { Value.self is any ExpressibleByNilLiteral.Type }
    public var wrappedValue: Value {
        get {
            lock.lock(); defer { lock.unlock() }
            if let value { return value }
            if let none = Value.self as? any ExpressibleByNilLiteral.Type { return none.init(nilLiteral: ()) as! Value }
            preconditionFailure("The intent's parameter “\(String(localized: title))” was read before it was given a value")
        }
        set { lock.lock(); value = newValue; lock.unlock() }
    }
    public var projectedValue: IntentParameter<Value> { self }

    // Asked of the person, on iOS: no one is asked here.
    public func needsValueError(_ dialog: IntentDialog? = nil) -> AppIntentError { AppIntentError(dialog) }
    public func needsDisambiguationError(among items: [Value.UnwrappedType], dialog: IntentDialog? = nil) -> AppIntentError { AppIntentError(dialog) }
    public func requestValue(_ dialog: IntentDialog? = nil) async throws -> Value.UnwrappedType { throw AppIntentError.Unrecoverable.refused }
    public func requestConfirmation(for item: Value.UnwrappedType, dialog: IntentDialog? = nil) async throws -> Bool { throw AppIntentError.Unrecoverable.refused }
    public func requestDisambiguation(among items: [Value.UnwrappedType], dialog: IntentDialog? = nil) async throws -> Value.UnwrappedType { throw AppIntentError.Unrecoverable.refused }
}

@propertyWrapper public final class IntentParameterDependency<Intent: AppIntent>: @unchecked Sendable {
    public init<each V>(_ keyPaths: repeat KeyPath<Intent, IntentParameter<each V>>) {}
    public var wrappedValue: IntentProjection<Intent>? { nil }
}
@dynamicMemberLookup public final class IntentProjection<Intent: AppIntent> {
    let intent: Intent
    init(_ intent: Intent) { self.intent = intent }
    public subscript<V>(dynamicMember keyPath: KeyPath<Intent, V>) -> V { intent[keyPath: keyPath] }
}

// MARK: - Dependencies

public final class AppDependencyManager: @unchecked Sendable {
    public static let shared = AppDependencyManager()
    public enum Error<Value>: LocalizedError { case failedToRetrieveDependency(AnyHashable, Value.Type), failedToLoadDependency(AnyHashable, Value.Type), incorrectDependencyType(AnyHashable, Value.Type, any Any.Type) }
    private let lock = NSLock()
    private var makers: [AnyHashable: () throws -> Any] = [:], made: [AnyHashable: Any] = [:]
    public init() {}
    public func add<Dependency: Sendable>(key: AnyHashable? = nil, dependency dependencyProvider: @autoclosure @escaping @Sendable () -> Dependency) { set(key ?? AnyHashable(ObjectIdentifier(Dependency.self)), dependencyProvider) }
    public func add<Dependency: Sendable>(key: AnyHashable? = nil, dependency dependencyProvider: @escaping @Sendable () throws -> Dependency) { set(key ?? AnyHashable(ObjectIdentifier(Dependency.self)), dependencyProvider) }
    private func set(_ key: AnyHashable, _ make: @escaping () throws -> Any) { lock.lock(); makers[key] = make; made[key] = nil; lock.unlock() }
    func get<Value>(_ key: AnyHashable?, _: Value.Type) -> Value? {
        let key = key ?? AnyHashable(ObjectIdentifier(Value.self))
        lock.lock(); let known = made[key], make = makers[key]; lock.unlock()
        if let known = known as? Value { return known }
        guard let value = (try? make?()) as? Value else { return nil }
        lock.lock(); made[key] = value; lock.unlock()
        return value
    }
}

@propertyWrapper public final class AppDependency<Value: Sendable>: @unchecked Sendable {
    private let key: AnyHashable?, manager: AppDependencyManager, fallback: (() -> Value)?
    private var value: Value?
    public init(key: AnyHashable? = nil, manager: AppDependencyManager = .shared) { self.key = key; self.manager = manager; fallback = nil }
    public init(key: AnyHashable? = nil, manager: AppDependencyManager = .shared, default defaultValueProvider: @autoclosure @escaping () -> Value) { self.key = key; self.manager = manager; fallback = defaultValueProvider }
    public var wrappedValue: Value {
        get {
            if let value { return value }
            guard let found = manager.get(key, Value.self) ?? fallback?() else { preconditionFailure("AppDependency: nothing was added for \(key.map { "\($0)" } ?? "\(Value.self)")") }
            value = found
            return found
        }
        set { value = newValue }
    }
    public var projectedValue: AppDependency<Value> { self }
}

// MARK: - Summaries (Shortcuts' sentence for an intent: written, shown nowhere)

public protocol ParameterSummary { associatedtype Intent: AppIntent }
public protocol _ParameterSummarySwitchCase { associatedtype Intent: AppIntent; associatedtype Value: _IntentValue; associatedtype Summary: ParameterSummary }

@resultBuilder public enum ParameterSummaryBuilder<Intent: AppIntent> {
    public static func buildExpression<C: ParameterSummary>(_ expression: C) -> C where C.Intent == Intent { expression }
    public static func buildBlock<C: ParameterSummary>(_ component: C) -> C { component }
}
@resultBuilder public enum ParameterSummaryKeyPathsBuilder<Intent: AppIntent> {
    public static func buildExpression<V>(_ expression: KeyPath<Intent, IntentParameter<V>>) -> [PartialKeyPath<Intent>] { [expression] }
    public static func buildBlock(_ components: [PartialKeyPath<Intent>]...) -> [PartialKeyPath<Intent>] { components.flatMap { $0 } }
}
@resultBuilder public enum ParameterSummaryCaseBuilder<Intent: AppIntent, Value: _IntentValue> {
    public static func buildExpression<C: _ParameterSummarySwitchCase>(_ expression: C) -> C where C.Intent == Intent, C.Value == Value { expression }
    public static func buildBlock<each C: _ParameterSummarySwitchCase>(_ components: repeat each C) -> ParameterSummaryTupleCaseCondition<Intent, Value, (repeat each C)> { ParameterSummaryTupleCaseCondition() }
}

public struct IntentParameterSummaryString<Intent: AppIntent>: ExpressibleByStringInterpolation {
    public init(stringLiteral value: String) {}
    public init(stringInterpolation: StringInterpolation) {}
    public struct StringInterpolation: StringInterpolationProtocol {
        public init(literalCapacity: Int, interpolationCount: Int) {}
        public mutating func appendLiteral(_ literal: String) {}
        public mutating func appendInterpolation<V>(_ keyPath: KeyPath<Intent, IntentParameter<V>>) {}
    }
}
public struct IntentParameterSummary<Intent: AppIntent>: ParameterSummary {
    public init() {}
    public init(_ summary: IntentParameterSummaryString<Intent>, table: String? = nil) {}
    public init(_ summary: IntentParameterSummaryString<Intent>, table: String? = nil, @ParameterSummaryKeyPathsBuilder<Intent> _ parameterKeyPaths: () -> [PartialKeyPath<Intent>]) {}
    public init(@ParameterSummaryKeyPathsBuilder<Intent> _ parameterKeyPaths: () -> [PartialKeyPath<Intent>]) {}
}

public enum HasValueComparisonOperator: Sendable { case hasAnyValue, hasNoValue }
public enum EquatableComparisonOperator: Sendable { case equalTo, notEqualTo }
public enum OneOfComparisonOperator: Sendable { case oneOf }
public enum ComparableComparisonOperator: Sendable { case lessThan, lessThanOrEqualTo, greaterThan, greaterThanOrEqualTo }
public enum StringComparisonOperator: Sendable { case contains, hasPrefix, hasSuffix }
public enum IntentWidgetFamily: Sendable { case systemSmall, systemMedium, systemLarge, systemExtraLarge, accessoryCircular, accessoryRectangular, accessoryInline }

public struct ParameterSummaryWhenCondition<Intent: AppIntent, WhenCondition: ParameterSummary, Otherwise: ParameterSummary>: ParameterSummary {
    public init<V>(_ keyPath: KeyPath<Intent, IntentParameter<V>>, _ comparison: HasValueComparisonOperator, @ParameterSummaryBuilder<Intent> _ whenCondition: () -> WhenCondition, @ParameterSummaryBuilder<Intent> otherwise: () -> Otherwise) {}
    public init<V>(_ keyPath: KeyPath<Intent, IntentParameter<V>>, _ comparison: EquatableComparisonOperator, _ value: V.UnwrappedType, @ParameterSummaryBuilder<Intent> _ whenCondition: () -> WhenCondition, @ParameterSummaryBuilder<Intent> otherwise: () -> Otherwise) {}
    public init<V>(_ keyPath: KeyPath<Intent, IntentParameter<V>>, _ comparison: OneOfComparisonOperator, _ values: [V.UnwrappedType], @ParameterSummaryBuilder<Intent> _ whenCondition: () -> WhenCondition, @ParameterSummaryBuilder<Intent> otherwise: () -> Otherwise) {}
    public init<V>(_ keyPath: KeyPath<Intent, IntentParameter<V>>, _ comparison: ComparableComparisonOperator, _ value: V.UnwrappedType, @ParameterSummaryBuilder<Intent> _ whenCondition: () -> WhenCondition, @ParameterSummaryBuilder<Intent> otherwise: () -> Otherwise) {}
    public init(widgetFamily: EquatableComparisonOperator, _ value: IntentWidgetFamily, @ParameterSummaryBuilder<Intent> _ whenCondition: () -> WhenCondition, @ParameterSummaryBuilder<Intent> otherwise: () -> Otherwise) {}
}
public struct ParameterSummarySwitchCondition<Intent: AppIntent, Value: _IntentValue, CaseCondition: _ParameterSummarySwitchCase>: ParameterSummary {
    public init(_ keyPath: KeyPath<Intent, IntentParameter<Value>>, @ParameterSummaryCaseBuilder<Intent, Value> _ cases: () -> CaseCondition) {}
}
public struct ParameterSummaryCaseCondition<Intent: AppIntent, Value: _IntentValue, Summary: ParameterSummary>: _ParameterSummarySwitchCase {
    public init(_ value: Value, @ParameterSummaryBuilder<Intent> _ summary: () -> Summary) {}
    public init(_ values: [Value], @ParameterSummaryBuilder<Intent> _ summary: () -> Summary) {}
}
public struct ParameterSummaryDefaultCaseCondition<Intent: AppIntent, Value: _IntentValue, Summary: ParameterSummary>: _ParameterSummarySwitchCase {
    public init(@ParameterSummaryBuilder<Intent> _ summary: () -> Summary) {}
}
public struct ParameterSummaryTupleCaseCondition<Intent: AppIntent, Value: _IntentValue, ValueType>: _ParameterSummarySwitchCase { public typealias Summary = Never }

// MARK: - Shortcuts

public enum AppShortcutPhraseToken: Sendable { case applicationName }
public struct AppShortcutPhrase<Intent: AppIntent>: ExpressibleByStringInterpolation {
    public init(_ phraseKey: String) {}
    public init(stringLiteral value: String) {}
    public init(stringInterpolation: StringInterpolation) {}
    public struct StringInterpolation: StringInterpolationProtocol {
        public init(literalCapacity: Int, interpolationCount: Int) {}
        public mutating func appendLiteral(_ literal: String) {}
        public mutating func appendInterpolation(_ token: AppShortcutPhraseToken) {}
        public mutating func appendInterpolation<V>(_ keyPath: KeyPath<Intent, IntentParameter<V>>) {}
    }
}
public struct AppShortcut {
    /// Runs the shortcut's intent.
    public let _perform: @Sendable () async throws -> Void
    public let shortTitle: LocalizedStringResource?, systemImageName: String?
    public init<Intent: AppIntent>(intent: Intent, phrases: [AppShortcutPhrase<Intent>], shortTitle: LocalizedStringResource? = nil, systemImageName: String? = nil) {
        _perform = { _ = try await intent.perform() }; self.shortTitle = shortTitle; self.systemImageName = systemImageName
    }
}
@resultBuilder public enum AppShortcutsBuilder {
    public static func buildExpression(_ component: AppShortcut) -> [AppShortcut] { [component] }
    public static func buildBlock(_ components: [AppShortcut]...) -> [AppShortcut] { components.flatMap { $0 } }
    public static func buildOptional(_ appShortcuts: [AppShortcut]?) -> [AppShortcut] { appShortcuts ?? [] }
    public static func buildEither(first: [AppShortcut]) -> [AppShortcut] { first }
    public static func buildEither(second: [AppShortcut]) -> [AppShortcut] { second }
    public static func buildLimitedAvailability(_ component: [AppShortcut]) -> [AppShortcut] { component }
}
public enum ShortcutTileColor: Hashable, Sendable { case blue, grape, grayBlue, grayBrown, grayGreen, lightBlue, lime, navy, orange, pink, purple, red, tangerine, teal, yellow }
public protocol AppShortcutsProvider {
    @AppShortcutsBuilder static var appShortcuts: [AppShortcut] { get }
    static var shortcutTileColor: ShortcutTileColor { get }
}
extension AppShortcutsProvider {
    public static var shortcutTileColor: ShortcutTileColor { .blue }
    public static func updateAppShortcutParameters() {}
}

public protocol AppIntentsPackage { static var includedPackages: [any AppIntentsPackage.Type] { get } }
extension AppIntentsPackage { public static var includedPackages: [any AppIntentsPackage.Type] { [] } }

// MARK: - Intents in views

extension Button {
    /// Runs the intent when tapped.
    public init<I: AppIntent>(intent: I, @ViewBuilder label: () -> Label) { self.init(action: { run(intent) }, label: label) }
    public init<I: AppIntent>(role: ButtonRole?, intent: I, @ViewBuilder label: () -> Label) { self.init(role: role, action: { run(intent) }, label: label) }
}
extension Button where Label == Text {
    public init(_ titleKey: LocalizedStringKey, intent: some AppIntent) { self.init(titleKey, action: { run(intent) }) }
    @_disfavoredOverload public init(_ title: some StringProtocol, intent: some AppIntent) { self.init(title, action: { run(intent) }) }
}
extension Toggle {
    public init<I: AppIntent>(isOn: Bool, intent: I, @ViewBuilder label: () -> Label) { self.init(isOn: Binding(get: { isOn }, set: { _ in run(intent) }), label: label) }
}
private func run<I: AppIntent>(_ intent: I) { Task { @MainActor in _ = try? await intent.perform() } }
