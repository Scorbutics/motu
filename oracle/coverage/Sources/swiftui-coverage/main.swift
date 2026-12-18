// swiftui-coverage: the coverage dashboard's syntax reader (oracle role; never links the engine).
//
//   swiftui-coverage inventory <SwiftUI.swiftinterface>...          → the API symbols, JSON
//   swiftui-coverage usage --inventory <inventory.json> <dir>...     → how often each symbol is used
//   swiftui-coverage tags --inventory <inventory.json> --module Name=<dir>... <Module.Type>...
//                                                                    → the symbols each case reaches
//   swiftui-coverage signatures <SwiftUI.swiftinterface>...          → each symbol's declarations in
//                                       full (types, generics, availability), for the case generator
//
// A SYMBOL is a public declaration of the interface: a type (`Text`), an initializer or method by
// its argument labels (`Text.init(_:)`, `View.padding(_:_:)`), a property or case (`Color.red`).
// Overloads that differ only in types share one symbol: usage is read without the type checker, so
// a call is resolved by its name and argument labels, and credits every symbol it could be.
import Foundation
import SwiftParser
import SwiftSyntax

// MARK: - Symbols

struct Param: Codable {
    var label: String?
    var hasDefault: Bool
    var isClosure: Bool
    var isVariadic: Bool
}

struct Symbol: Codable {
    var id: String
    var kind: String
    var owner: String?
    var name: String
    var params: [Param]?
    var isStatic: Bool
}

func simpleName(_ type: String) -> String {
    var t = type
    if let lt = t.firstIndex(of: "<") { t = String(t[..<lt]) }
    t = t.trimmingCharacters(in: .whitespaces)
    if t.hasPrefix("SwiftUI.") { t = String(t.dropFirst("SwiftUI.".count)) }
    if t.hasPrefix("SwiftUICore.") { t = String(t.dropFirst("SwiftUICore.".count)) }
    return t
}

func selector(_ name: String, _ params: [Param]) -> String {
    "\(name)(" + params.map { ($0.label ?? "_") + ":" }.joined() + ")"
}

func params(_ clause: FunctionParameterClauseSyntax) -> [Param] {
    clause.parameters.map { p in
        let first = p.firstName.text
        let type = p.type.trimmedDescription
        return Param(
            label: first == "_" ? nil : first,
            hasDefault: p.defaultValue != nil,
            isClosure: type.contains("->"),
            isVariadic: p.ellipsis != nil
        )
    }
}

// MARK: - Inventory

final class InventoryReader: SyntaxVisitor {
    var symbols: [String: Symbol] = [:]
    private var owners: [(name: String, isProtocol: Bool, isPublic: Bool)] = []

    init() { super.init(viewMode: .sourceAccurate) }

    private func isPublic(_ modifiers: DeclModifierListSyntax) -> Bool {
        modifiers.contains { ["public", "open"].contains($0.name.text) }
    }

    private func isStatic(_ modifiers: DeclModifierListSyntax) -> Bool {
        modifiers.contains { ["static", "class"].contains($0.name.text) }
    }

    /// Not on iOS, SPI, or hidden: not part of the iOS API.
    private func excluded(_ attributes: AttributeListSyntax) -> Bool {
        for element in attributes {
            guard case let .attribute(attribute) = element else { continue }
            let name = attribute.attributeName.trimmedDescription
            if name == "_spi" || name == "_spi_available" { return true }
            if name == "available", let args = attribute.arguments?.trimmedDescription {
                let parts = args.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
                if parts.contains("unavailable"), let platform = parts.first, platform == "iOS" || platform == "*" { return true }
            }
        }
        return false
    }

    /// Members count when their owner is public and they are (protocol requirements always are).
    private func memberVisible(_ modifiers: DeclModifierListSyntax) -> Bool {
        guard let owner = owners.last else { return isPublic(modifiers) }
        guard owner.isPublic else { return false }
        return owner.isProtocol || isPublic(modifiers)
    }

    private var ownerName: String? { owners.last?.name }

    private func add(_ symbol: Symbol) {
        if symbol.name.hasPrefix("_") || (symbol.owner?.split(separator: ".").contains { $0.hasPrefix("_") } ?? false) { return }
        if symbols[symbol.id] == nil { symbols[symbol.id] = symbol }
    }

    private func pushType(_ name: String, _ modifiers: DeclModifierListSyntax, _ attributes: AttributeListSyntax, isProtocol: Bool) {
        let qualified = ownerName.map { "\($0).\(name)" } ?? name
        let visible = memberVisible(modifiers) && !excluded(attributes)
        if visible { add(Symbol(id: qualified, kind: isProtocol ? "protocol" : "type", owner: ownerName, name: name, params: nil, isStatic: false)) }
        owners.append((qualified, isProtocol, visible))
    }

    override func visit(_ node: StructDeclSyntax) -> SyntaxVisitorContinueKind { pushType(node.name.text, node.modifiers, node.attributes, isProtocol: false); return .visitChildren }
    override func visitPost(_ node: StructDeclSyntax) { owners.removeLast() }
    override func visit(_ node: ClassDeclSyntax) -> SyntaxVisitorContinueKind { pushType(node.name.text, node.modifiers, node.attributes, isProtocol: false); return .visitChildren }
    override func visitPost(_ node: ClassDeclSyntax) { owners.removeLast() }
    override func visit(_ node: EnumDeclSyntax) -> SyntaxVisitorContinueKind { pushType(node.name.text, node.modifiers, node.attributes, isProtocol: false); return .visitChildren }
    override func visitPost(_ node: EnumDeclSyntax) { owners.removeLast() }
    override func visit(_ node: ActorDeclSyntax) -> SyntaxVisitorContinueKind { pushType(node.name.text, node.modifiers, node.attributes, isProtocol: false); return .visitChildren }
    override func visitPost(_ node: ActorDeclSyntax) { owners.removeLast() }
    override func visit(_ node: ProtocolDeclSyntax) -> SyntaxVisitorContinueKind { pushType(node.name.text, node.modifiers, node.attributes, isProtocol: true); return .visitChildren }
    override func visitPost(_ node: ProtocolDeclSyntax) { owners.removeLast() }

    override func visit(_ node: ExtensionDeclSyntax) -> SyntaxVisitorContinueKind {
        // An extension's members are public one by one; it adds to the extended type, wherever declared.
        owners.append((simpleName(node.extendedType.trimmedDescription), false, !excluded(node.attributes)))
        return .visitChildren
    }
    override func visitPost(_ node: ExtensionDeclSyntax) { owners.removeLast() }

    override func visit(_ node: TypeAliasDeclSyntax) -> SyntaxVisitorContinueKind {
        if memberVisible(node.modifiers), !excluded(node.attributes) {
            let id = ownerName.map { "\($0).\(node.name.text)" } ?? node.name.text
            add(Symbol(id: id, kind: "type", owner: ownerName, name: node.name.text, params: nil, isStatic: false))
        }
        return .skipChildren
    }

    override func visit(_ node: FunctionDeclSyntax) -> SyntaxVisitorContinueKind {
        guard memberVisible(node.modifiers), !excluded(node.attributes) else { return .skipChildren }
        let name = node.name.text
        guard let first = name.unicodeScalars.first, CharacterSet.letters.contains(first) || first == "_" else { return .skipChildren }
        let ps = params(node.signature.parameterClause)
        let id = (ownerName.map { "\($0)." } ?? "") + selector(name, ps)
        add(Symbol(id: id, kind: "func", owner: ownerName, name: name, params: ps, isStatic: isStatic(node.modifiers)))
        return .skipChildren
    }

    override func visit(_ node: InitializerDeclSyntax) -> SyntaxVisitorContinueKind {
        guard let owner = ownerName, memberVisible(node.modifiers), !excluded(node.attributes) else { return .skipChildren }
        let ps = params(node.signature.parameterClause)
        add(Symbol(id: "\(owner).\(selector("init", ps))", kind: "init", owner: owner, name: "init", params: ps, isStatic: true))
        return .skipChildren
    }

    override func visit(_ node: VariableDeclSyntax) -> SyntaxVisitorContinueKind {
        guard memberVisible(node.modifiers), !excluded(node.attributes) else { return .skipChildren }
        for binding in node.bindings {
            guard let pattern = binding.pattern.as(IdentifierPatternSyntax.self) else { continue }
            let name = pattern.identifier.text
            let id = (ownerName.map { "\($0)." } ?? "") + name
            add(Symbol(id: id, kind: "var", owner: ownerName, name: name, params: nil, isStatic: isStatic(node.modifiers)))
        }
        return .skipChildren
    }

    override func visit(_ node: EnumCaseDeclSyntax) -> SyntaxVisitorContinueKind {
        guard let owner = owners.last, owner.isPublic, !excluded(node.attributes) else { return .skipChildren }
        for element in node.elements {
            let name = element.name.text
            let ps = element.parameterClause.map { clause in
                clause.parameters.map { Param(label: $0.firstName?.text, hasDefault: $0.defaultValue != nil, isClosure: false, isVariadic: false) }
            }
            add(Symbol(id: "\(owner.name).\(name)", kind: "case", owner: owner.name, name: name, params: ps, isStatic: true))
        }
        return .skipChildren
    }

    override func visit(_ node: SubscriptDeclSyntax) -> SyntaxVisitorContinueKind {
        guard let owner = ownerName, memberVisible(node.modifiers), !excluded(node.attributes) else { return .skipChildren }
        let ps = params(node.parameterClause)
        add(Symbol(id: "\(owner).\(selector("subscript", ps))", kind: "subscript", owner: owner, name: "subscript", params: ps, isStatic: false))
        return .skipChildren
    }
}


// MARK: - Signatures (for the case generator)

struct SigParam: Codable {
    var label: String?
    var name: String
    var type: String
    var hasDefault: Bool
}

/// One declaration of a symbol (overloads that share an id are several).
struct Signature: Codable {
    var id: String
    var kind: String
    var owner: String?
    var name: String
    var isStatic: Bool
    var params: [SigParam]?
    /// The declared type of a var, or what a func returns.
    var type: String?
    var generics: String?
    /// The declaration's own `where`, then its extension's.
    var constraints: [String]
    /// For a type: what it conforms to.
    var inherits: [String]?
    /// iOS: introduced (nil when not stated), deprecated (any deprecation stated for iOS or all platforms).
    var introduced: String?
    var deprecated: Bool
    var mutating: Bool
    var effects: String?
}

func clean(_ type: String) -> String {
    type.replacingOccurrences(of: "SwiftUICore.", with: "").replacingOccurrences(of: "SwiftUI.", with: "")
        .replacingOccurrences(of: "CoreFoundation.", with: "").replacingOccurrences(of: "CoreGraphics.", with: "")
        .replacingOccurrences(of: "Swift.", with: "").replacingOccurrences(of: "Foundation.", with: "")
}

final class SignatureReader: SyntaxVisitor {
    let inventory: Set<String>
    var signatures: [Signature] = []
    private var owners: [(name: String, constraints: [String], introduced: String?, deprecated: Bool)] = []

    init(inventory: Set<String>) { self.inventory = inventory; super.init(viewMode: .sourceAccurate) }

    private func availability(_ attributes: AttributeListSyntax) -> (String?, Bool) {
        var introduced: String?, deprecated = false
        for element in attributes {
            guard case let .attribute(attribute) = element, attribute.attributeName.trimmedDescription == "available",
                  let args = attribute.arguments?.trimmedDescription else { continue }
            let parts = args.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
            guard let platform = parts.first else { continue }
            // The short form names each platform with its version, iOS anywhere in the list:
            // `@available(macOS 15.4, iOS 18.4, *)`.
            if let short = parts.first(where: { $0.hasPrefix("iOS ") }) {
                introduced = String(short.dropFirst(4))
            } else if platform == "iOS" {
                for part in parts {
                    if part.hasPrefix("introduced:") { introduced = part.dropFirst("introduced:".count).trimmingCharacters(in: .whitespaces) }
                    if part.hasPrefix("deprecated") { deprecated = true }
                }
            } else if platform == "*" {
                if parts.contains(where: { $0.hasPrefix("deprecated") }) { deprecated = true }
            }
        }
        return (introduced, deprecated)
    }

    private func whereList(_ clause: GenericWhereClauseSyntax?) -> [String] {
        clause?.requirements.map { clean($0.requirement.trimmedDescription) } ?? []
    }

    private func push(_ name: String, _ attributes: AttributeListSyntax, _ constraints: [String]) {
        let qualified = owners.last.map { "\($0.name).\(name)" } ?? name
        let (introduced, deprecated) = availability(attributes)
        owners.append((qualified, constraints, introduced ?? owners.last?.introduced, deprecated || (owners.last?.deprecated ?? false)))
    }

    private func record(_ id: String, kind: String, name: String, attributes: AttributeListSyntax, modifiers: DeclModifierListSyntax,
                        params: [SigParam]? = nil, type: String? = nil, generics: String? = nil, constraints: [String] = [],
                        inherits: [String]? = nil, effects: String? = nil) {
        guard inventory.contains(id) else { return }
        let (introduced, deprecated) = availability(attributes)
        signatures.append(Signature(
            id: id, kind: kind, owner: owners.last?.name, name: name,
            isStatic: modifiers.contains { ["static", "class"].contains($0.name.text) },
            params: params, type: type.map(clean), generics: generics.map(clean),
            constraints: constraints + (owners.last?.constraints ?? []),
            inherits: inherits, introduced: introduced ?? owners.last?.introduced,
            deprecated: deprecated || (owners.last?.deprecated ?? false),
            mutating: modifiers.contains { $0.name.text == "mutating" }, effects: effects
        ))
    }

    private func sigParams(_ clause: FunctionParameterClauseSyntax) -> [SigParam] {
        clause.parameters.map { p in
            SigParam(label: p.firstName.text == "_" ? nil : p.firstName.text, name: (p.secondName ?? p.firstName).text,
                     type: clean(p.type.trimmedDescription) + (p.ellipsis != nil ? "..." : ""), hasDefault: p.defaultValue != nil)
        }
    }

    private func typeDecl(_ name: String, _ attributes: AttributeListSyntax, _ modifiers: DeclModifierListSyntax,
                          _ inheritance: InheritanceClauseSyntax?, _ generics: GenericParameterClauseSyntax?, _ whereClause: GenericWhereClauseSyntax?, kind: String) {
        let id = owners.last.map { "\($0.name).\(name)" } ?? name
        record(id, kind: kind, name: name, attributes: attributes, modifiers: modifiers, generics: generics?.trimmedDescription,
               constraints: whereList(whereClause), inherits: inheritance?.inheritedTypes.map { clean($0.type.trimmedDescription) } ?? [])
        push(name, attributes, [])
    }

    override func visit(_ node: StructDeclSyntax) -> SyntaxVisitorContinueKind { typeDecl(node.name.text, node.attributes, node.modifiers, node.inheritanceClause, node.genericParameterClause, node.genericWhereClause, kind: "struct"); return .visitChildren }
    override func visitPost(_ node: StructDeclSyntax) { owners.removeLast() }
    override func visit(_ node: ClassDeclSyntax) -> SyntaxVisitorContinueKind { typeDecl(node.name.text, node.attributes, node.modifiers, node.inheritanceClause, node.genericParameterClause, node.genericWhereClause, kind: "class"); return .visitChildren }
    override func visitPost(_ node: ClassDeclSyntax) { owners.removeLast() }
    override func visit(_ node: EnumDeclSyntax) -> SyntaxVisitorContinueKind { typeDecl(node.name.text, node.attributes, node.modifiers, node.inheritanceClause, node.genericParameterClause, node.genericWhereClause, kind: "enum"); return .visitChildren }
    override func visitPost(_ node: EnumDeclSyntax) { owners.removeLast() }
    override func visit(_ node: ActorDeclSyntax) -> SyntaxVisitorContinueKind { typeDecl(node.name.text, node.attributes, node.modifiers, node.inheritanceClause, node.genericParameterClause, node.genericWhereClause, kind: "actor"); return .visitChildren }
    override func visitPost(_ node: ActorDeclSyntax) { owners.removeLast() }
    override func visit(_ node: ProtocolDeclSyntax) -> SyntaxVisitorContinueKind { typeDecl(node.name.text, node.attributes, node.modifiers, node.inheritanceClause, nil, node.genericWhereClause, kind: "protocol"); return .visitChildren }
    override func visitPost(_ node: ProtocolDeclSyntax) { owners.removeLast() }

    override func visit(_ node: ExtensionDeclSyntax) -> SyntaxVisitorContinueKind {
        let (introduced, deprecated) = availability(node.attributes)
        let extended = simpleName(node.extendedType.trimmedDescription)
        // A conformance added by an extension (`extension Text : View`): what the type is, for the generator.
        if let inheritance = node.inheritanceClause, inventory.contains(extended) {
            signatures.append(Signature(id: extended, kind: "conformance", owner: nil, name: extended, isStatic: false, params: nil, type: nil,
                                        generics: nil, constraints: whereList(node.genericWhereClause),
                                        inherits: inheritance.inheritedTypes.map { clean($0.type.trimmedDescription) },
                                        introduced: introduced, deprecated: deprecated, mutating: false, effects: nil))
        }
        owners.append((extended, whereList(node.genericWhereClause), introduced, deprecated))
        return .visitChildren
    }
    override func visitPost(_ node: ExtensionDeclSyntax) { owners.removeLast() }

    override func visit(_ node: TypeAliasDeclSyntax) -> SyntaxVisitorContinueKind {
        let id = owners.last.map { "\($0.name).\(node.name.text)" } ?? node.name.text
        record(id, kind: "typealias", name: node.name.text, attributes: node.attributes, modifiers: node.modifiers, type: node.initializer.value.trimmedDescription)
        return .skipChildren
    }

    override func visit(_ node: FunctionDeclSyntax) -> SyntaxVisitorContinueKind {
        let ps = params(node.signature.parameterClause)
        let id = (owners.last.map { "\($0.name)." } ?? "") + selector(node.name.text, ps)
        record(id, kind: "func", name: node.name.text, attributes: node.attributes, modifiers: node.modifiers,
               params: sigParams(node.signature.parameterClause), type: node.signature.returnClause?.type.trimmedDescription ?? "Void",
               generics: node.genericParameterClause?.trimmedDescription, constraints: whereList(node.genericWhereClause),
               effects: node.signature.effectSpecifiers?.trimmedDescription)
        return .skipChildren
    }

    override func visit(_ node: InitializerDeclSyntax) -> SyntaxVisitorContinueKind {
        guard let owner = owners.last?.name else { return .skipChildren }
        let ps = params(node.signature.parameterClause)
        record("\(owner).\(selector("init", ps))", kind: "init", name: "init", attributes: node.attributes, modifiers: node.modifiers,
               params: sigParams(node.signature.parameterClause), type: node.optionalMark != nil ? "\(owner)?" : owner,
               generics: node.genericParameterClause?.trimmedDescription, constraints: whereList(node.genericWhereClause),
               effects: node.signature.effectSpecifiers?.trimmedDescription)
        return .skipChildren
    }

    override func visit(_ node: VariableDeclSyntax) -> SyntaxVisitorContinueKind {
        for binding in node.bindings {
            guard let pattern = binding.pattern.as(IdentifierPatternSyntax.self) else { continue }
            let id = (owners.last.map { "\($0.name)." } ?? "") + pattern.identifier.text
            record(id, kind: "var", name: pattern.identifier.text, attributes: node.attributes, modifiers: node.modifiers,
                   type: binding.typeAnnotation?.type.trimmedDescription)
        }
        return .skipChildren
    }

    override func visit(_ node: EnumCaseDeclSyntax) -> SyntaxVisitorContinueKind {
        guard let owner = owners.last?.name else { return .skipChildren }
        for element in node.elements {
            let ps = element.parameterClause.map { clause in
                clause.parameters.map { SigParam(label: $0.firstName?.text, name: ($0.secondName ?? $0.firstName)?.text ?? "_", type: clean($0.type.trimmedDescription), hasDefault: $0.defaultValue != nil) }
            }
            var signature = Signature(id: "\(owner).\(element.name.text)", kind: "case", owner: owner, name: element.name.text, isStatic: true,
                                      params: ps, type: owner, generics: nil, constraints: [], inherits: nil, introduced: nil, deprecated: false, mutating: false, effects: nil)
            guard inventory.contains(signature.id) else { continue }
            let (introduced, deprecated) = availability(node.attributes)
            signature.introduced = introduced ?? owners.last?.introduced
            signature.deprecated = deprecated || (owners.last?.deprecated ?? false)
            signatures.append(signature)
        }
        return .skipChildren
    }
}

// MARK: - Usage

/// Resolves what a source file uses against the inventory, by name and argument labels.
final class UsageReader: SyntaxVisitor {
    let byName: [String: [Symbol]]
    let typesBySimpleName: [String: [Symbol]]
    var counts: [String: Int] = [:]

    init(inventory: [Symbol]) {
        byName = Dictionary(grouping: inventory.filter { $0.kind != "type" && $0.kind != "protocol" }, by: \.name)
        typesBySimpleName = Dictionary(grouping: inventory.filter { $0.kind == "type" || $0.kind == "protocol" }, by: { String($0.id.split(separator: ".").last ?? "") })
        super.init(viewMode: .sourceAccurate)
    }

    private func credit(_ ids: [String]) { for id in Set(ids) { counts[id, default: 0] += 1 } }

    /// The labels a call passes: nil for an unlabeled argument, "{" for the first trailing closure.
    private func labels(_ call: FunctionCallExprSyntax) -> [String?] {
        var out: [String?] = call.arguments.map { $0.label?.text }
        if call.trailingClosure != nil { out.append("{") }
        for extra in call.additionalTrailingClosures { out.append(extra.label.text) }
        return out
    }

    private func matches(_ ps: [Param], _ args: [String?]) -> Bool {
        var i = 0
        for p in ps {
            if i < args.count {
                let a = args[i]
                let fits = a == "{" ? p.isClosure : a == p.label
                if fits {
                    i += 1
                    if p.isVariadic { while i < args.count, args[i] == nil { i += 1 } }
                    continue
                }
            }
            if !p.hasDefault, !p.isVariadic { return false }
        }
        return i == args.count
    }

    /// A type named in source: the top-level one when there is one (`Button`, not `Alert.Button`).
    private func types(named name: String) -> [Symbol] {
        let all = typesBySimpleName[name] ?? []
        let top = all.filter { $0.owner == nil }
        return top.isEmpty ? all : top
    }

    /// Names the standard library's collections and optionals use, which a SwiftUI protocol declares
    /// too (`Gesture.map`): on an instance of unknown type, they are taken as the standard library's.
    static let standardLibraryNames: Set<String> = ["map", "flatMap", "compactMap", "filter", "reduce", "forEach", "first", "last", "contains", "sorted", "count", "isEmpty", "min", "max", "prefix", "suffix", "reversed", "enumerated", "joined", "append", "insert", "remove"]

    lazy var protocols: Set<String> = Set(typesBySimpleName.values.flatMap { $0 }.filter { $0.kind == "protocol" }.map(\.id))

    /// What a member reached through `base` could be. A SwiftUI type as the base names its owner; a
    /// leading dot (no base) is a static member or case of the contextual type; any other expression
    /// is an instance of an unknown type, credited only for modifier-like members, those that some
    /// protocol (View, Shape, Scene…) declares: `x.id` or `x.count` is most often not SwiftUI's.
    private func resolve(_ name: String, base: ExprSyntax?, called args: [String?]?) -> [Symbol] {
        if let ref = base?.as(DeclReferenceExprSyntax.self), !types(named: ref.baseName.text).isEmpty {
            return members(name, owner: ref.baseName.text, called: args)
        }
        let candidates = members(name, owner: nil, called: args)
        if base == nil { return candidates.filter { $0.isStatic || $0.kind == "case" } }
        if Self.standardLibraryNames.contains(name) { return [] }
        guard candidates.contains(where: { $0.owner.map { protocols.contains($0) } ?? false }) else { return [] }
        return candidates.filter { !$0.isStatic }
    }

    /// Candidates named `name`, on `owner` when the base names a type that has some.
    private func members(_ name: String, owner: String?, called args: [String?]?) -> [Symbol] {
        var candidates = byName[name] ?? []
        if let args {
            candidates = candidates.filter { ($0.kind == "func" || $0.kind == "init" || $0.kind == "case") && $0.params.map { matches($0, args) } ?? args.isEmpty }
        } else {
            candidates = candidates.filter { $0.kind == "var" || $0.kind == "case" }
        }
        if let owner {
            let owned = candidates.filter { $0.owner.map(simpleName) == owner || $0.owner?.split(separator: ".").last.map(String.init) == owner }
            if !owned.isEmpty { return owned }
            return []
        }
        return candidates
    }

    override func visit(_ node: FunctionCallExprSyntax) -> SyntaxVisitorContinueKind {
        let args = labels(node)
        if let ref = node.calledExpression.as(DeclReferenceExprSyntax.self) {
            let name = ref.baseName.text
            let owners = types(named: name)
            if !owners.isEmpty {
                credit(owners.map(\.id))
                credit(owners.flatMap { members("init", owner: $0.id, called: args) }.map(\.id))
            } else {
                credit((byName[name] ?? []).filter { $0.owner == nil && $0.params.map { matches($0, args) } ?? false }.map(\.id))
            }
        } else if let member = node.calledExpression.as(MemberAccessExprSyntax.self) {
            credit(resolve(member.declName.baseName.text, base: member.base, called: args).map(\.id))
        }
        return .visitChildren
    }

    override func visit(_ node: MemberAccessExprSyntax) -> SyntaxVisitorContinueKind {
        // Called members are credited by their call; here, properties and cases.
        if node.parent?.as(FunctionCallExprSyntax.self)?.calledExpression.id == node.id { return .visitChildren }
        credit(resolve(node.declName.baseName.text, base: node.base, called: nil).map(\.id))
        return .visitChildren
    }

    override func visit(_ node: DeclReferenceExprSyntax) -> SyntaxVisitorContinueKind {
        // A type used as a value or a base (`Color.red`, `Text.self`); its calls are credited above.
        if node.parent?.as(FunctionCallExprSyntax.self) == nil { credit(types(named: node.baseName.text).map(\.id)) }
        return .visitChildren
    }

    override func visit(_ node: IdentifierTypeSyntax) -> SyntaxVisitorContinueKind {
        credit(types(named: node.name.text).map(\.id))
        return .visitChildren
    }

    override func visit(_ node: AttributeSyntax) -> SyntaxVisitorContinueKind {
        credit(types(named: node.attributeName.trimmedDescription).map(\.id))
        return .visitChildren
    }
}

// MARK: - Cases: what a view reaches in its module

/// Per file: the names it declares (types, and members of its extensions) and the names it uses.
final class NamesReader: SyntaxVisitor {
    var declared: Set<String> = []
    var used: Set<String> = []
    init() { super.init(viewMode: .sourceAccurate) }
    override func visit(_ node: StructDeclSyntax) -> SyntaxVisitorContinueKind { declared.insert(node.name.text); return .visitChildren }
    override func visit(_ node: ClassDeclSyntax) -> SyntaxVisitorContinueKind { declared.insert(node.name.text); return .visitChildren }
    override func visit(_ node: EnumDeclSyntax) -> SyntaxVisitorContinueKind { declared.insert(node.name.text); return .visitChildren }
    override func visit(_ node: ExtensionDeclSyntax) -> SyntaxVisitorContinueKind {
        for member in node.memberBlock.members {
            if let v = member.decl.as(VariableDeclSyntax.self) {
                for b in v.bindings { if let p = b.pattern.as(IdentifierPatternSyntax.self) { declared.insert(p.identifier.text) } }
            } else if let f = member.decl.as(FunctionDeclSyntax.self) { declared.insert(f.name.text) }
        }
        return .visitChildren
    }
    override func visit(_ node: DeclReferenceExprSyntax) -> SyntaxVisitorContinueKind { used.insert(node.baseName.text); return .visitChildren }
    override func visit(_ node: IdentifierTypeSyntax) -> SyntaxVisitorContinueKind { used.insert(node.name.text); return .visitChildren }
}

func swiftFiles(in dir: String) -> [String] {
    guard let e = FileManager.default.enumerator(atPath: dir) else { return [] }
    return e.compactMap { $0 as? String }
        .filter { $0.hasSuffix(".swift") && !$0.contains("/.build/") && !$0.hasPrefix(".build/") }
        .map { "\(dir)/\($0)" }.sorted()
}

func parse(_ path: String) -> SourceFileSyntax? {
    guard let text = try? String(contentsOfFile: path, encoding: .utf8) else { return nil }
    return Parser.parse(source: text)
}

func loadInventory(_ path: String) throws -> [Symbol] {
    try JSONDecoder().decode([Symbol].self, from: Data(contentsOf: URL(fileURLWithPath: path)))
}

func printJSON<T: Encodable>(_ value: T) throws {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys]
    FileHandle.standardOutput.write(try encoder.encode(value))
    FileHandle.standardOutput.write("\n".data(using: .utf8)!)
}

func option(_ args: inout [String], _ name: String) -> [String] {
    var values: [String] = []
    while let i = args.firstIndex(of: name), i + 1 < args.count {
        values.append(args[i + 1])
        args.removeSubrange(i ... i + 1)
    }
    return values
}

// MARK: - Main

var args = Array(CommandLine.arguments.dropFirst())
guard let command = args.first else {
    FileHandle.standardError.write("usage: swiftui-coverage inventory|usage|tags …\n".data(using: .utf8)!)
    exit(2)
}
args.removeFirst()

switch command {
case "inventory":
    let reader = InventoryReader()
    for path in args {
        guard let tree = parse(path) else { FileHandle.standardError.write("cannot read \(path)\n".data(using: .utf8)!); exit(2) }
        reader.walk(tree)
    }
    try printJSON(reader.symbols.values.sorted { $0.id < $1.id })

case "signatures":
    let inventory = try loadInventory(option(&args, "--inventory").first ?? "")
    let reader = SignatureReader(inventory: Set(inventory.map(\.id)))
    for path in args {
        guard let tree = parse(path) else { FileHandle.standardError.write("cannot read \(path)\n".data(using: .utf8)!); exit(2) }
        reader.walk(tree)
    }
    try printJSON(reader.signatures)

case "usage":
    let inventory = try loadInventory(option(&args, "--inventory").first ?? "")
    let reader = UsageReader(inventory: inventory)
    var files = 0
    for dir in args { for file in swiftFiles(in: dir) { if let tree = parse(file) { reader.walk(tree); files += 1 } } }
    FileHandle.standardError.write("\(files) Swift files read\n".data(using: .utf8)!)
    try printJSON(reader.counts)

case "tags":
    let inventory = try loadInventory(option(&args, "--inventory").first ?? "")
    var modules: [String: [String]] = [:]
    for spec in option(&args, "--module") {
        let parts = spec.split(separator: "=", maxSplits: 1).map(String.init)
        guard parts.count == 2 else { continue }
        modules[parts[0], default: []].append(contentsOf: swiftFiles(in: parts[1]))
    }
    var tags: [String: [String]] = [:]
    // Each file parsed once, whatever the number of targets (a generated module has one per case).
    var trees: [String: SourceFileSyntax] = [:]
    var names: [String: NamesReader] = [:]
    for file in Set(modules.values.flatMap { $0 }) {
        guard let tree = parse(file) else { continue }
        trees[file] = tree
        let reader = NamesReader(); reader.walk(tree); names[file] = reader
    }
    for target in args {
        let parts = target.split(separator: ".", maxSplits: 1).map(String.init)
        guard parts.count == 2, let files = modules[parts[0]] else { tags[target] = []; continue }
        // From the file declaring the target type, every file declaring a name a reached file uses.
        var reached: Set<String> = Set(files.filter { names[$0]?.declared.contains(parts[1]) ?? false })
        var frontier = Array(reached)
        while let file = frontier.popLast() {
            for other in files where !reached.contains(other) {
                if let used = names[file]?.used, let declared = names[other]?.declared, !used.isDisjoint(with: declared) {
                    reached.insert(other); frontier.append(other)
                }
            }
        }
        let usage = UsageReader(inventory: inventory)
        for file in reached.sorted() { if let tree = trees[file] { usage.walk(tree) } }
        tags[target] = usage.counts.keys.sorted()
    }
    try printJSON(tags)

default:
    FileHandle.standardError.write("unknown command \(command)\n".data(using: .utf8)!)
    exit(2)
}
