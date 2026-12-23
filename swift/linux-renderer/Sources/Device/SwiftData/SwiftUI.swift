// SwiftData in a view, as iOS's SwiftUI overlay declares it (Apple's documentation: Query,
// View.modelContainer, View.modelContext, EnvironmentValues.modelContext): a view's environment holds a
// context, and @Query fetches from it in the view's body, so the view redraws when the context changes
// or a model it shows does.
import AppleStubs
import SwiftUI

extension EnvironmentValues {
    /// The view's context. Without a container above the view, one of an empty container of its own.
    public var modelContext: ModelContext {
        get { self[ModelContextKey.self] }
        set { self[ModelContextKey.self] = newValue }
    }
}

private struct ModelContextKey: EnvironmentKey {
    nonisolated(unsafe) static let defaultValue: ModelContext = ModelContext(try! ModelContainer(for: Schema([])))
}

@propertyWrapper
public struct Query<Element: PersistentModel, Result>: DynamicProperty {
    @Environment(\.modelContext) public var modelContext: ModelContext
    let descriptor: FetchDescriptor<Element>
    let animation: Animation?
    /// The error of the last fetch, if it failed (it shows no models then).
    public var fetchError: (any Error)? { result.error }

    public var wrappedValue: Result {
        ((try? result.get()) ?? []) as! Result
    }

    private var result: Swift.Result<[Element], any Error> {
        Swift.Result { try modelContext.fetch(descriptor) }
    }
}

extension Swift.Result {
    fileprivate var error: Failure? { if case .failure(let e) = self { return e } else { return nil } }
}

extension Query where Result == [Element] {
    public init(_ descriptor: FetchDescriptor<Element>, animation: Animation? = nil) {
        self.descriptor = descriptor
        self.animation = animation
    }
    public init(filter: Predicate<Element>? = nil, sort: [SortDescriptor<Element>] = [], animation: Animation? = nil) {
        self.init(FetchDescriptor(predicate: filter, sortBy: sort), animation: animation)
    }
    public init<Value: Comparable>(filter: Predicate<Element>? = nil, sort keyPath: KeyPath<Element, Value>, order: SortOrder = .forward, animation: Animation? = nil) {
        self.init(FetchDescriptor(predicate: filter, sortBy: [SortDescriptor(keyPath, order: order)]), animation: animation)
    }
    public init<Value: Comparable>(filter: Predicate<Element>? = nil, sort keyPath: KeyPath<Element, Value?>, order: SortOrder = .forward, animation: Animation? = nil) {
        self.init(FetchDescriptor(predicate: filter, sortBy: [SortDescriptor(keyPath, order: order)]), animation: animation)
    }
    public init(filter: Predicate<Element>? = nil, sort keyPath: KeyPath<Element, String>, order: SortOrder = .forward, animation: Animation? = nil) {
        self.init(FetchDescriptor(predicate: filter, sortBy: [SortDescriptor(keyPath, order: order)]), animation: animation)
    }
}

extension View {
    /// The container's main context, for this view and those it contains.
    @MainActor public func modelContainer(_ container: ModelContainer) -> some View {
        environment(\.modelContext, container.mainContext)
    }

    /// A container made once for this view, for the model types (an in-memory store on Linux, whatever
    /// `inMemory` says: a renderer's mount is a fresh device).
    @MainActor public func modelContainer(
        for modelType: any PersistentModel.Type, inMemory: Bool = false, isAutosaveEnabled: Bool = true,
        isUndoEnabled: Bool = false, onSetup: @escaping (Swift.Result<ModelContainer, any Error>) -> Void = { _ in }
    ) -> some View {
        modelContainer(for: [modelType], inMemory: inMemory, isAutosaveEnabled: isAutosaveEnabled, isUndoEnabled: isUndoEnabled, onSetup: onSetup)
    }

    @MainActor public func modelContainer(
        for modelTypes: [any PersistentModel.Type], inMemory: Bool = false, isAutosaveEnabled: Bool = true,
        isUndoEnabled: Bool = false, onSetup: @escaping (Swift.Result<ModelContainer, any Error>) -> Void = { _ in }
    ) -> some View {
        modifier(MadeContainer(made: MadeContainer.Made(types: modelTypes, autosave: isAutosaveEnabled, onSetup: onSetup)))
    }

    /// A context for this view and those it contains.
    public func modelContext(_ modelContext: ModelContext) -> some View {
        environment(\.modelContext, modelContext)
    }
}

extension Scene {
    /// The container's main context, for the scene's views.
    @MainActor public func modelContainer(_ container: ModelContainer) -> some Scene {
        environment(\.modelContext, container.mainContext)
    }

    /// A container for the model types, made the first time the app's body asks for it and kept while it runs.
    @MainActor public func modelContainer(
        for modelType: any PersistentModel.Type, inMemory: Bool = false, isAutosaveEnabled: Bool = true,
        isUndoEnabled: Bool = false, onSetup: @escaping (Swift.Result<ModelContainer, any Error>) -> Void = { _ in }
    ) -> some Scene {
        modelContainer(for: [modelType], inMemory: inMemory, isAutosaveEnabled: isAutosaveEnabled, isUndoEnabled: isUndoEnabled, onSetup: onSetup)
    }

    @MainActor public func modelContainer(
        for modelTypes: [any PersistentModel.Type], inMemory: Bool = false, isAutosaveEnabled: Bool = true,
        isUndoEnabled: Bool = false, onSetup: @escaping (Swift.Result<ModelContainer, any Error>) -> Void = { _ in }
    ) -> some Scene {
        let key = "SwiftData.Scene.modelContainer(\(modelTypes.map { "\($0)" }))"
        let made = Stub.statics.get(key, key, MadeContainer.Made(types: modelTypes, autosave: isAutosaveEnabled, onSetup: onSetup)) as MadeContainer.Made
        Stub.statics.set(key, made)
        return modelContainer(made.container)
    }
}

/// The container `.modelContainer(for:)` makes, kept in the view's state: made the first time the view
/// is drawn, the same one after.
private struct MadeContainer: ViewModifier {
    @State var made: Made

    final class Made {
        let types: [any PersistentModel.Type]
        let autosave: Bool
        let onSetup: (Swift.Result<ModelContainer, any Error>) -> Void
        init(types: [any PersistentModel.Type], autosave: Bool, onSetup: @escaping (Swift.Result<ModelContainer, any Error>) -> Void) {
            self.types = types
            self.autosave = autosave
            self.onSetup = onSetup
        }
        @MainActor lazy var container: ModelContainer = {
            let result = Swift.Result { try ModelContainer(for: Schema(types), configurations: [ModelConfiguration(isStoredInMemoryOnly: true)]) }
            onSetup(result)
            let container = (try? result.get()) ?? (try! ModelContainer(for: Schema([])))
            container.mainContext.autosaveEnabled = autosave
            return container
        }()
    }

    func body(content: Content) -> some View {
        content.environment(\.modelContext, made.container.mainContext)
    }
}
