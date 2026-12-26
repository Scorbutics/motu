// SwiftData's macros on Linux (docs/proposals/ios-coredata-swiftdata.md), written from their public
// declarations (the pinned SDK's SwiftData.swiftinterface) and Apple's documentation, not from Apple's
// implementation. `@Model` makes a class an observable persistent model, with what `@Observable` gives
// (the engine's Observation, so a view that reads a model updates when it changes) and the
// PersistentModel conformance the store (Sources/Device/SwiftData) works on. The property macros
// (`@Attribute`, `@Relationship`, `@Transient`) and `#Unique`, `#Index` describe the schema: the
// in-memory store keeps none of what they say, and they expand to nothing.
import SwiftCompilerPlugin
import SwiftSyntax
import SwiftSyntaxBuilder
import SwiftSyntaxMacros

@main
struct SwiftDataMacrosPlugin: CompilerPlugin {
    let providingMacros: [Macro.Type] = [
        PersistentModelMacro.self, NoPeerMacro.self, NoDeclarationMacro.self, ModelActorMacro.self,
    ]
}

public struct PersistentModelMacro {
    static let registrar = "_$observationRegistrar"
}

extension PersistentModelMacro: MemberMacro {
    public static func expansion(
        of node: AttributeSyntax, providingMembersOf declaration: some DeclGroupSyntax,
        conformingTo protocols: [TypeSyntax], in context: some MacroExpansionContext
    ) throws -> [DeclSyntax] {
        guard let type = declaration.as(ClassDeclSyntax.self)?.name.trimmed else { return [] }
        return [
            "@ObservationIgnored private let \(raw: registrar) = ObservationRegistrar()",
            """
            internal nonisolated func access<Member>(keyPath: KeyPath<\(type), Member>) {
            \(raw: registrar).access(self, keyPath: keyPath)
            }
            """,
            """
            internal nonisolated func withMutation<Member, MutationResult>(keyPath: KeyPath<\(type), Member>, _ mutation: () throws -> MutationResult) rethrows -> MutationResult {
            try \(raw: registrar).withMutation(of: self, keyPath: keyPath, mutation)
            }
            """,
        ]
    }
}

extension PersistentModelMacro: MemberAttributeMacro {
    /// Every stored instance property is tracked, as `@Observable` tracks it, except a transient one
    /// or one the class says not to observe.
    public static func expansion(
        of node: AttributeSyntax, attachedTo declaration: some DeclGroupSyntax,
        providingAttributesFor member: some DeclSyntaxProtocol, in context: some MacroExpansionContext
    ) throws -> [AttributeSyntax] {
        guard let property = member.as(VariableDeclSyntax.self), property.isTrackable else { return [] }
        return ["@ObservationTracked"]
    }
}

extension PersistentModelMacro: ExtensionMacro {
    public static func expansion(
        of node: AttributeSyntax, attachedTo declaration: some DeclGroupSyntax,
        providingExtensionsOf type: some TypeSyntaxProtocol, conformingTo protocols: [TypeSyntax],
        in context: some MacroExpansionContext
    ) throws -> [ExtensionDeclSyntax] {
        [try ExtensionDeclSyntax("extension \(type.trimmed): SwiftData.PersistentModel {}")]
    }
}

/// `@Attribute`, `@Relationship`, `@Transient`: nothing added.
public struct NoPeerMacro: PeerMacro {
    public static func expansion(
        of node: AttributeSyntax, providingPeersOf declaration: some DeclSyntaxProtocol,
        in context: some MacroExpansionContext
    ) throws -> [DeclSyntax] { [] }
}

/// `#Unique`, `#Index`: nothing declared.
public struct NoDeclarationMacro: DeclarationMacro {
    public static func expansion(
        of node: some FreestandingMacroExpansionSyntax, in context: some MacroExpansionContext
    ) throws -> [DeclSyntax] { [] }
}

/// `@ModelActor`: the container, the executor and the initializer an actor needs to work on models.
public struct ModelActorMacro: MemberMacro, ExtensionMacro {
    public static func expansion(
        of node: AttributeSyntax, providingMembersOf declaration: some DeclGroupSyntax,
        conformingTo protocols: [TypeSyntax], in context: some MacroExpansionContext
    ) throws -> [DeclSyntax] {
        let access = declaration.modifiers.contains { [.keyword(.public), .keyword(.package)].contains($0.name.tokenKind) } ? "public " : ""
        return [
            "\(raw: access)nonisolated let modelExecutor: any SwiftData.ModelExecutor",
            "\(raw: access)nonisolated let modelContainer: SwiftData.ModelContainer",
            """
            \(raw: access)init(modelContainer: SwiftData.ModelContainer) {
            self.modelExecutor = SwiftData.DefaultSerialModelExecutor(modelContext: modelContainer.sharedContext)
            self.modelContainer = modelContainer
            }
            """,
        ]
    }
    public static func expansion(
        of node: AttributeSyntax, attachedTo declaration: some DeclGroupSyntax,
        providingExtensionsOf type: some TypeSyntaxProtocol, conformingTo protocols: [TypeSyntax],
        in context: some MacroExpansionContext
    ) throws -> [ExtensionDeclSyntax] {
        [try ExtensionDeclSyntax("extension \(type.trimmed): SwiftData.ModelActor {}")]
    }
}

extension VariableDeclSyntax {
    var isTrackable: Bool {
        guard bindingSpecifier.tokenKind == .keyword(.var), bindings.count == 1,
              let binding = bindings.first, binding.pattern.is(IdentifierPatternSyntax.self) else { return false }
        if modifiers.contains(where: { [.keyword(.static), .keyword(.class), .keyword(.lazy)].contains($0.name.tokenKind) }) {
            return false
        }
        let attributes = attributes.compactMap { $0.as(AttributeSyntax.self)?.attributeName.trimmedDescription }
        if attributes.contains(where: { ["Transient", "ObservationIgnored", "ObservationTracked"].contains($0) }) { return false }
        // A computed property, or one with observers of its own: not storage to track.
        if let accessors = binding.accessorBlock?.accessors {
            if case .getter = accessors { return false }
            if case .accessors(let list) = accessors,
               list.contains(where: { [.keyword(.get), .keyword(.set), .keyword(.willSet), .keyword(.didSet), .keyword(._modify)].contains($0.accessorSpecifier.tokenKind) }) {
                return false
            }
        }
        return true
    }
}
