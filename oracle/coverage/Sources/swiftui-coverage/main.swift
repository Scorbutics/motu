// swiftui-coverage: the coverage dashboard's syntax reader (oracle role; never links the engine).
//
//   swiftui-coverage inventory <SwiftUI.swiftinterface>...          → the API symbols, JSON
//   swiftui-coverage usage --inventory <inventory.json> <dir>...     → how often each symbol is used
//   swiftui-coverage tags --inventory <inventory.json> --module Name=<dir>... <Module.Type>...
//                                                                    → the symbols each case reaches
//   swiftui-coverage signatures <SwiftUI.swiftinterface>...          → each symbol's declarations in
//                                       full (types, generics, availability), for the case generator
//   swiftui-coverage stubs --framework <Name> --used <usage.json> <interface>...
//                                    → a framework's Linux stub, Swift (Stubs.swift)
// `--framework <Name>` reads that framework's interface instead of SwiftUI's (inventory, usage, stubs);
// `--imports <Name>` makes `usage` read only the files importing it.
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

/// The modules whose name a symbol id leaves out: SwiftUI's, or the framework `--framework` names.
var moduleNames: Set<String> = ["SwiftUI", "SwiftUICore"]

func simpleName(_ type: String) -> String {
    var t = type
    if let lt = t.firstIndex(of: "<") { t = String(t[..<lt]) }
    t = t.trimmingCharacters(in: .whitespaces)
    if let dot = t.firstIndex(of: "."), moduleNames.contains(String(t[..<dot])) { t = String(t[t.index(after: dot)...]) }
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
    /// Each symbol's declarations (overloads share an id): the parameter types an implicit member
    /// passed to it is typed by. Empty: implicit members are typed by no call (`--signatures` absent).
    let signatures: [String: [Signature]]
    let typeIDs: Set<String>
    var counts: [String: Int] = [:]

    init(inventory: [Symbol], signatures: [Signature] = []) {
        byName = Dictionary(grouping: inventory.filter { $0.kind != "type" && $0.kind != "protocol" }, by: \.name)
        typesBySimpleName = Dictionary(grouping: inventory.filter { $0.kind == "type" || $0.kind == "protocol" }, by: { String($0.id.split(separator: ".").last ?? "") })
        self.signatures = Dictionary(grouping: signatures, by: \.id)
        typeIDs = Set(inventory.filter { $0.kind == "type" || $0.kind == "protocol" }.map(\.id))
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
    /// A nested type named bare (`Context`, `Value`) is only in scope inside its owner or a type
    /// conforming to it, as Swift resolves it: `Context` in a UIViewRepresentable is
    /// UIViewRepresentable.Context, and in a type conforming to none of them it names none of them.
    private func types(named name: String, at node: Syntax? = nil) -> [Symbol] {
        let all = typesBySimpleName[name] ?? []
        let top = all.filter { $0.owner == nil }
        if !top.isEmpty { return top }
        guard let node else { return all }
        let scope = enclosingTypeNames(node)
        return all.filter { symbol in
            guard let owner = symbol.owner else { return false }
            return scope.contains(owner) || scope.contains(String(owner.split(separator: ".").last ?? ""))
        }
    }

    /// The types a node is declared in, and what they (and the extensions it is in) conform to.
    private func enclosingTypeNames(_ node: Syntax) -> Set<String> {
        var out: Set<String> = []
        func add(_ type: String) {
            let t = simpleName(type)
            out.insert(t)
            if let last = t.split(separator: ".").last { out.insert(String(last)) }
        }
        func add(_ clause: InheritanceClauseSyntax?) { for inherited in clause?.inheritedTypes ?? [] { add(inherited.type.trimmedDescription) } }
        var current = node.parent
        while let n = current {
            if let d = n.as(StructDeclSyntax.self) { add(d.name.text); add(d.inheritanceClause) }
            else if let d = n.as(ClassDeclSyntax.self) { add(d.name.text); add(d.inheritanceClause) }
            else if let d = n.as(EnumDeclSyntax.self) { add(d.name.text); add(d.inheritanceClause) }
            else if let d = n.as(ActorDeclSyntax.self) { add(d.name.text); add(d.inheritanceClause) }
            else if let d = n.as(ExtensionDeclSyntax.self) { add(d.extendedType.trimmedDescription); add(d.inheritanceClause) }
            else if let d = n.as(ProtocolDeclSyntax.self) { add(d.name.text); add(d.inheritanceClause) }
            current = n.parent
        }
        return out
    }

    /// Names the standard library's collections and optionals use, which a SwiftUI protocol declares
    /// too (`Gesture.map`): on an instance of unknown type, they are taken as the standard library's.
    static let standardLibraryNames: Set<String> = ["map", "flatMap", "compactMap", "filter", "reduce", "forEach", "first", "last", "contains", "sorted", "count", "isEmpty", "min", "max", "prefix", "suffix", "reversed", "enumerated", "joined", "append", "insert", "remove"]

    lazy var protocols: Set<String> = Set(typesBySimpleName.values.flatMap { $0 }.filter { $0.kind == "protocol" }.map(\.id))

    /// What a member reached through `base` could be. A SwiftUI type as the base names its owner; a
    /// leading dot (no base) is a static member or case of the contextual type; any other expression
    /// is an instance of an unknown type, credited only for modifier-like members, those that some
    /// protocol (View, Shape, Scene…) declares: `x.id` or `x.count` is most often not SwiftUI's.
    private func resolve(_ name: String, base: ExprSyntax?, called args: [String?]?, at node: MemberAccessExprSyntax? = nil) -> [Symbol] {
        if let ref = base?.as(DeclReferenceExprSyntax.self), !types(named: ref.baseName.text, at: Syntax(ref)).isEmpty {
            return members(name, owner: ref.baseName.text, called: args)
        }
        // A nested type written whole as the base (`Edge.Set.top`): that type's member.
        if let base, base.is(MemberAccessExprSyntax.self), let owner = nestedType(base) {
            return members(name, owner: owner, called: args)
        }
        let candidates = members(name, owner: nil, called: args)
        if base == nil {
            // An implicit member (`.title`, `.none`) is a static member or case of the type its context
            // expects: only that type's is credited, and none when no context says which type (Swift's
            // own `Optional.none`, a `switch` over a type not SwiftUI's).
            guard let node, let owners = expectedTypes(of: node) else { return [] }
            return candidates.filter { ($0.isStatic || $0.kind == "case") && $0.owner.map(owners.contains) ?? false }
        }
        if Self.standardLibraryNames.contains(name) { return [] }
        // A base whose type the source shows (`Image("x")`, `Text("a").bold()`): the member on that
        // type, else on the nearest protocol it conforms to that declares it (`Image("x").frame` is
        // View's). A typed base reaching no SwiftUI member reached the app's own.
        if let base, let typed = typeOf(base) {
            for level in lineage(typed) {
                let owned = candidates.filter { !$0.isStatic && $0.owner.map(level.contains) ?? false }
                if !owned.isEmpty { return owned }
            }
            return []
        }
        // A base the source does not type (a variable, a parameter): a modifier some protocol declares
        // (View's, Shape's…) is taken as that protocol's, not as every concrete type's of that name.
        // Only a modifier, a func: a property requirement (`body`, which View, Scene, App, Widget and
        // a dozen more declare) read on an unknown base names none of them.
        return candidates.filter { !$0.isStatic && $0.kind == "func" && $0.owner.map { protocols.contains($0) } ?? false }
    }

    /// The nested SwiftUI type an expression names (`Edge.Set`, `DragGesture.Value`), when it names one.
    func nestedType(_ expr: ExprSyntax) -> String? {
        guard let member = expr.as(MemberAccessExprSyntax.self), let base = member.base else { return nil }
        let outer: String
        if let ref = base.as(DeclReferenceExprSyntax.self) {
            guard let found = types(named: ref.baseName.text, at: Syntax(ref)).first else { return nil }
            outer = found.id
        } else if let inner = nestedType(base) {
            outer = inner
        } else {
            return nil
        }
        let id = "\(outer).\(member.declName.baseName.text)"
        return typeIDs.contains(id) ? id : nil
    }

    // MARK: The type an expression has, when the source shows it

    /// What each type or protocol conforms to (its declaration's and its extensions' `inherits`).
    lazy var conformances: [String: Set<String>] = {
        var out: [String: Set<String>] = [:]
        for (id, declarations) in signatures where typeIDs.contains(id) {
            for d in declarations { for inherited in d.inherits ?? [] { out[id, default: []].formUnion(owners(of: inherited, in: nil)) } }
        }
        return out
    }()

    /// The types, then what they conform to, level by level (nearest first).
    func lineage(_ types: Set<String>) -> [Set<String>] {
        var levels = [types]
        var seen = types
        while let last = levels.last {
            let next = Set(last.flatMap { conformances[$0] ?? [] }).subtracting(seen)
            if next.isEmpty { break }
            seen.formUnion(next)
            levels.append(next)
        }
        return levels
    }

    private var typeCache: [SyntaxIdentifier: Set<String>?] = [:]

    /// The SwiftUI types an expression has, when its source shows them: a type's initializer, a call
    /// or property of SwiftUI's (what its declaration returns: `some View` is a View; `Self` the base's
    /// type), an implicit member (the type its context expects). Nil when it does not.
    func typeOf(_ expr: ExprSyntax) -> Set<String>? {
        if let known = typeCache[expr.id] { return known }
        typeCache[expr.id] = .some(nil)
        let found = computeType(expr)
        typeCache[expr.id] = .some(found)
        return found
    }

    private func computeType(_ expr: ExprSyntax) -> Set<String>? {
        if let paren = expr.as(TupleExprSyntax.self), paren.elements.count == 1, let inner = paren.elements.first {
            return typeOf(inner.expression)
        }
        if let chained = expr.as(OptionalChainingExprSyntax.self) { return typeOf(chained.expression) }
        if let forced = expr.as(ForceUnwrapExprSyntax.self) { return typeOf(forced.expression) }
        if let call = expr.as(FunctionCallExprSyntax.self) {
            if let ref = call.calledExpression.as(DeclReferenceExprSyntax.self) {
                let owners = types(named: ref.baseName.text, at: Syntax(ref))
                return owners.isEmpty ? nil : Set(owners.map(\.id))
            }
            if let nested = nestedType(call.calledExpression) { return [nested] }
            guard let member = call.calledExpression.as(MemberAccessExprSyntax.self) else { return nil }
            return returned(by: callees(call), base: member.base)
        }
        if let member = expr.as(MemberAccessExprSyntax.self) {
            if member.declName.baseName.text == "self", let base = member.base { return typeOf(base) }
            let symbols = resolve(member.declName.baseName.text, base: member.base, called: nil, at: member)
            return returned(by: symbols, base: member.base)
        }
        return nil
    }

    /// What the symbols give: an initializer its owner; a func what it returns; a var its type;
    /// a case its enum.
    private func returned(by symbols: [Symbol], base: ExprSyntax?) -> Set<String>? {
        var out: Set<String> = []
        for symbol in symbols {
            if symbol.kind == "init" || symbol.kind == "case" { if let owner = symbol.owner { out.insert(owner) }; continue }
            for signature in signatures[symbol.id] ?? [] {
                guard let type = signature.type else { continue }
                if type == "Self" || type == "Self?" {
                    if let base, let typed = typeOf(base) { out.formUnion(typed) } else if let owner = symbol.owner { out.insert(owner) }
                    continue
                }
                out.formUnion(owners(of: type, in: signature))
            }
        }
        return out.isEmpty ? nil : out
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

    // MARK: The type an implicit member's context expects

    /// The symbols a call can be, as its visit credits them.
    private func callees(_ call: FunctionCallExprSyntax) -> [Symbol] {
        let args = labels(call)
        if let ref = call.calledExpression.as(DeclReferenceExprSyntax.self) {
            let owners = types(named: ref.baseName.text, at: Syntax(ref))
            if !owners.isEmpty { return owners.flatMap { members("init", owner: $0.id, called: args) } }
            return (byName[ref.baseName.text] ?? []).filter { $0.owner == nil && $0.params.map { matches($0, args) } ?? false }
        }
        if let member = call.calledExpression.as(MemberAccessExprSyntax.self) {
            return resolve(member.declName.baseName.text, base: member.base, called: args, at: member)
        }
        return []
    }

    /// The type ids an implicit member's chain is expected to be (`.title` and `.title.bold()` alike:
    /// Swift types an implicit member chain by its whole). Nil when its context names no type.
    func expectedTypes(of node: MemberAccessExprSyntax) -> Set<String>? {
        // The chain's outermost expression: members and calls on it, optional chaining, `!`.
        var chain = Syntax(node)
        while let parent = chain.parent {
            if let m = parent.as(MemberAccessExprSyntax.self), m.base.map(Syntax.init)?.id == chain.id { chain = parent; continue }
            if let c = parent.as(FunctionCallExprSyntax.self), Syntax(c.calledExpression).id == chain.id { chain = parent; continue }
            if parent.is(OptionalChainingExprSyntax.self) || parent.is(ForceUnwrapExprSyntax.self) { chain = parent; continue }
            break
        }
        return expected(at: chain)
    }

    private func expected(at expr: Syntax) -> Set<String>? {
        guard let parent = expr.parent else { return nil }
        // An argument: the type of the parameter it is passed to, in each overload the call can be.
        if let argument = parent.as(LabeledExprSyntax.self), let list = argument.parent?.as(LabeledExprListSyntax.self),
           let call = list.parent?.as(FunctionCallExprSyntax.self) {
            let index = list.firstIndex(where: { $0.id == argument.id }).map { list.distance(from: list.startIndex, to: $0) } ?? 0
            let args = labels(call)
            var out: Set<String> = []
            for symbol in callees(call) {
                for signature in signatures[symbol.id] ?? [] {
                    guard let params = signature.params, let slot = assign(params, args), let p = slot[index] else { continue }
                    out.formUnion(owners(of: params[p].type, in: signature))
                }
            }
            return out.isEmpty ? nil : out
        }
        // Either branch of a ternary (`isLarge ? .title : .body`): the type the ternary is expected to be.
        // Unfolded, as the parser leaves it: `cond ? then : else` is a sequence whose ternary holds the
        // then branch and is followed by the else branch.
        if let ternary = parent.as(UnresolvedTernaryExprSyntax.self), ternary.thenExpression.id == expr.id,
           let sequence = ternary.parent?.parent?.as(SequenceExprSyntax.self) {
            return expected(at: Syntax(sequence))
        }
        if let list = parent.as(ExprListSyntax.self), let sequence = list.parent?.as(SequenceExprSyntax.self),
           let index = list.firstIndex(where: { $0.id == expr.id }), index != list.startIndex,
           list[list.index(before: index)].is(UnresolvedTernaryExprSyntax.self) {
            return expected(at: Syntax(sequence))
        }
        if let ternary = parent.as(TernaryExprSyntax.self),
           ternary.thenExpression.id == expr.id || ternary.elseExpression.id == expr.id {
            return expected(at: Syntax(ternary))
        }
        // An attribute's argument (`@ScaledMetric(relativeTo: .title)`): the attribute type's initializer.
        if let argument = parent.as(LabeledExprSyntax.self), let list = argument.parent?.as(LabeledExprListSyntax.self),
           let attribute = list.parent?.as(AttributeSyntax.self) {
            let index = list.firstIndex(where: { $0.id == argument.id }).map { list.distance(from: list.startIndex, to: $0) } ?? 0
            var args: [String?] = list.map { $0.label?.text }
            // A property wrapper's initializer takes the wrapped value first, from the declaration.
            var offset = 0
            if attribute.parent?.parent?.as(VariableDeclSyntax.self) != nil { args.insert("wrappedValue", at: 0); offset = 1 }
            var out: Set<String> = []
            for owner in types(named: attribute.attributeName.trimmedDescription) {
                for symbol in members("init", owner: owner.id, called: args) {
                    for signature in signatures[symbol.id] ?? [] {
                        guard let params = signature.params, let slot = assign(params, args), let p = slot[index + offset] else { continue }
                        out.formUnion(owners(of: params[p].type, in: signature))
                    }
                }
            }
            return out.isEmpty ? nil : out
        }
        // An element of an array literal: the type its context expects, its brackets read away below.
        if let element = parent.as(ArrayElementSyntax.self), let array = element.parent?.parent?.as(ArrayExprSyntax.self) {
            return expected(at: Syntax(array))
        }
        // A declared type: `let x: Font = .title`, a parameter's default value.
        if let initializer = parent.as(InitializerClauseSyntax.self) {
            if let binding = initializer.parent?.as(PatternBindingSyntax.self), let annotation = binding.typeAnnotation {
                return nonEmpty(owners(of: annotation.type.trimmedDescription, in: nil))
            }
            if let param = initializer.parent?.as(FunctionParameterSyntax.self) {
                return nonEmpty(owners(of: param.type.trimmedDescription, in: nil))
            }
        }
        return nil
    }

    private func nonEmpty(_ s: Set<String>) -> Set<String>? { s.isEmpty ? nil : s }

    /// Which parameter each argument fills (`labels` order), as `matches` aligns them; nil if they
    /// do not fit. A trailing closure fills a parameter of function type.
    private func assign(_ ps: [SigParam], _ args: [String?]) -> [Int: Int]? {
        var out: [Int: Int] = [:]
        var i = 0
        for (k, p) in ps.enumerated() {
            let variadic = p.type.hasSuffix("...")
            if i < args.count {
                let a = args[i]
                let fits = a == "{" ? p.type.contains("->") : a == p.label
                if fits {
                    out[i] = k; i += 1
                    if variadic { while i < args.count, args[i] == nil { out[i] = k; i += 1 } }
                    continue
                }
            }
            if !p.hasDefault, !variadic { return nil }
        }
        return i == args.count ? out : nil
    }

    /// The SwiftUI types a declared type names, for its implicit members: optionality, `some`/`any`,
    /// an array's brackets and a variadic's dots read away; a generic parameter read as what its
    /// constraints require (`S : ShapeStyle` → ShapeStyle); a protocol composition as each of its parts.
    func owners(of type: String, in signature: Signature?) -> Set<String> {
        var t = clean(type).trimmingCharacters(in: .whitespaces)
        for prefix in ["inout ", "__owned ", "borrowing ", "consuming ", "@escaping ", "@autoclosure ", "some ", "any "] where t.hasPrefix(prefix) {
            t = String(t.dropFirst(prefix.count))
        }
        while t.hasSuffix("?") || t.hasSuffix("!") { t.removeLast() }
        if t.hasSuffix("...") { t.removeLast(3) }
        if t.hasPrefix("["), t.hasSuffix("]"), !t.contains(":") { t = String(t.dropFirst().dropLast()) }
        if t.hasPrefix("("), t.hasSuffix(")"), !t.contains("->") { t = String(t.dropFirst().dropLast()) }
        if t.contains("->") { return [] }
        var names = t.split(separator: "&").map { $0.trimmingCharacters(in: .whitespaces) }
        if let signature, names.count == 1 {
            let generic = names[0]
            let required = signature.constraints.compactMap { c -> [String]? in
                let parts = c.split(separator: ":", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces) }
                guard parts.count == 2, parts[0] == generic else { return nil }
                return parts[1].split(separator: "&").map { $0.trimmingCharacters(in: .whitespaces) }
            }.flatMap { $0 }
            if !required.isEmpty { names = required }
        }
        var out: Set<String> = []
        for name in names {
            let base = name.split(separator: "<").first.map(String.init) ?? name
            if typeIDs.contains(base) { out.insert(base); continue }
            for symbol in types(named: String(base.split(separator: ".").last ?? "")) where symbol.id.hasSuffix(base) { out.insert(symbol.id) }
        }
        return out
    }

    override func visit(_ node: FunctionCallExprSyntax) -> SyntaxVisitorContinueKind {
        let args = labels(node)
        if let ref = node.calledExpression.as(DeclReferenceExprSyntax.self) {
            let name = ref.baseName.text
            let owners = types(named: name, at: Syntax(ref))
            if !owners.isEmpty {
                credit(owners.map(\.id))
                credit(owners.flatMap { members("init", owner: $0.id, called: args) }.map(\.id))
            } else {
                credit((byName[name] ?? []).filter { $0.owner == nil && $0.params.map { matches($0, args) } ?? false }.map(\.id))
            }
        } else if let nested = nestedType(node.calledExpression) {
            // `Edge.Set(.top)`: the nested type and its initializer.
            credit([nested])
            credit(members("init", owner: nested, called: args).map(\.id))
        } else if let member = node.calledExpression.as(MemberAccessExprSyntax.self) {
            credit(resolve(member.declName.baseName.text, base: member.base, called: args, at: member).map(\.id))
        }
        return .visitChildren
    }

    override func visit(_ node: MemberAccessExprSyntax) -> SyntaxVisitorContinueKind {
        // Called members are credited by their call; here, properties and cases.
        if node.parent?.as(FunctionCallExprSyntax.self)?.calledExpression.id == node.id { return .visitChildren }
        // A nested type named as a value or a base (`Edge.Set` in `Edge.Set.top`): that type.
        if let nested = nestedType(ExprSyntax(node)) { credit([nested]); return .visitChildren }
        credit(resolve(node.declName.baseName.text, base: node.base, called: nil, at: node).map(\.id))
        return .visitChildren
    }

    override func visit(_ node: DeclReferenceExprSyntax) -> SyntaxVisitorContinueKind {
        // A type used as a value or a base (`Color.red`, `Text.self`); its calls are credited above.
        if node.parent?.as(FunctionCallExprSyntax.self) == nil { credit(types(named: node.baseName.text, at: Syntax(node)).map(\.id)) }
        return .visitChildren
    }

    override func visit(_ node: IdentifierTypeSyntax) -> SyntaxVisitorContinueKind {
        credit(types(named: node.name.text, at: Syntax(node)).map(\.id))
        return .visitChildren
    }

    /// A nested type named whole (`Edge.Set`, `DragGesture.Value`): that type.
    override func visit(_ node: MemberTypeSyntax) -> SyntaxVisitorContinueKind {
        let id = simpleName(node.trimmedDescription.replacingOccurrences(of: " ", with: ""))
        if typeIDs.contains(id) { credit([id]) }
        return .visitChildren
    }

    override func visit(_ node: AttributeSyntax) -> SyntaxVisitorContinueKind {
        credit(types(named: node.attributeName.trimmedDescription, at: Syntax(node)).map(\.id))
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

/// Whether a file imports the module (`import UIKit`, `@preconcurrency import UIKit`, `import UIKit.UIView`).
func imports(_ tree: SourceFileSyntax, _ module: String) -> Bool {
    tree.statements.contains { item in
        guard let decl = item.item.as(ImportDeclSyntax.self) else { return false }
        return decl.path.first?.name.text == module
    }
}

func loadInventory(_ path: String) throws -> [Symbol] {
    try JSONDecoder().decode([Symbol].self, from: Data(contentsOf: URL(fileURLWithPath: path)))
}

/// `--signatures <signatures.json>` (the `signatures` command's output): what types implicit members.
func loadSignatures(_ args: inout [String]) throws -> [Signature] {
    guard let path = option(&args, "--signatures").first else { return [] }
    return try JSONDecoder().decode([Signature].self, from: Data(contentsOf: URL(fileURLWithPath: path)))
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
// `--framework Name`: ids of that framework's interface, not SwiftUI's (oracle/stubs/generate.mjs).
for name in option(&args, "--framework") { moduleNames = [name] }
// `--imports Name` (usage): only the files that import it are read; given again, those that import any
// (a framework another re-exports: AVFAudio, through AVFoundation).
let importsFilter = option(&args, "--imports")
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
    let reader = UsageReader(inventory: inventory, signatures: try loadSignatures(&args))
    var files = 0
    for dir in args {
        for file in swiftFiles(in: dir) {
            guard let tree = parse(file) else { continue }
            if !importsFilter.isEmpty, !importsFilter.contains(where: { imports(tree, $0) }) { continue }
            reader.walk(tree); files += 1
        }
    }
    FileHandle.standardError.write("\(files) Swift files read\n".data(using: .utf8)!)
    try printJSON(reader.counts)

case "tags":
    let inventory = try loadInventory(option(&args, "--inventory").first ?? "")
    let signatures = try loadSignatures(&args)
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
        let usage = UsageReader(inventory: inventory, signatures: signatures)
        for file in reached.sorted() { if let tree = trees[file] { usage.walk(tree) } }
        tags[target] = usage.counts.keys.sorted()
    }
    try printJSON(tags)

case "stubs":
    try runStubs(&args)

default:
    FileHandle.standardError.write("unknown command \(command)\n".data(using: .utf8)!)
    exit(2)
}
