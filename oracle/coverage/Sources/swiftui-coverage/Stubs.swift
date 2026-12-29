// `stubs`: a framework's Linux stub, generated from its public interface (docs/proposals/ios-apple-stubs.md).
//
//   swiftui-coverage stubs --framework UIKit --used <usage.json> [--drop <ids.json>] [--map <map.json>]
//                          <UIKit.synthesized.swift | UIKit.swiftinterface>...      → Swift source
//
// The interface is the pinned SDK's (the oracle's interfaces job), Swift text whether Swift printed it
// from a module or synthesized it from Objective-C headers. What is written is motu's: the
// DECLARATIONS an app reaches (a symbol `usage` counted in the mined apps, by the inventory's ids), the
// types they name, and bodies that hold no behaviour of Apple's:
// - a method does nothing; a value comes from AppleStubs' `Stub.value` (0, "", nil, [], a default
//   object), and a property set on an object keeps its value on that object;
// - knobs and witnesses (kind B) and drawing (kind A) are added by hand, beside the generated file.
// `--drop`: the ids a previous round could not compile on Linux (generate.mjs's loop); `--map`: the
// lines each id was written on, for that loop.
import Foundation
import SwiftParser
import SwiftSyntax

/// A declaration of the interface, by the inventory's id.
final class StubDecl {
    let id: String
    let node: DeclSyntax
    /// The type this declaration is a member of (an id), nil at the top level.
    let owner: String?
    /// For types: their members, in the interface's order (several declarations may share an id).
    var members: [StubDecl] = []
    /// For extensions: the extended type (the id, without the module's name).
    var extended: String?
    init(id: String, node: DeclSyntax, owner: String?) { self.id = id; self.node = node; self.owner = owner }

    var isType: Bool { [.classDecl, .structDecl, .enumDecl, .protocolDecl, .actorDecl].contains(node.kind) }
    var isExtension: Bool { node.kind == .extensionDecl }
}

/// Elements of a member block or file, `#if` blocks flattened to their first clause: the interface's
/// newest form, which the Linux compiler (6.3) reads.
func flatten(_ items: [DeclSyntax]) -> [DeclSyntax] {
    items.flatMap { item -> [DeclSyntax] in
        guard let config = item.as(IfConfigDeclSyntax.self) else { return [item] }
        guard let first = config.clauses.first, let elements = first.elements else { return [] }
        switch elements {
        case let .decls(list): return flatten(list.map(\.decl))
        case let .statements(list): return flatten(list.compactMap { $0.item.as(DeclSyntax.self) })
        default: return []
        }
    }
}

/// An interface parsed; a type its printer could not write (`<<error type>>`) as a name nothing has, so
/// that it costs its own declaration and not the rest of the file.
func parseInterface(_ path: String) -> SourceFileSyntax? {
    guard let text = try? String(contentsOfFile: path, encoding: .utf8) else { return nil }
    return Parser.parse(source: text.replacingOccurrences(of: "<<error type>>", with: "_UnprintedType")
        // A C callback's own C type, which Linux's importer would look up.
        .replacingOccurrences(of: ",\\s*cType:\\s*\"[^\"]*\"", with: "", options: .regularExpression))
}

final class StubIndex {
    var types: [String: StubDecl] = [:]
    var typeOrder: [String] = []
    var extensions: [StubDecl] = []
    /// Types of the frameworks this one imports (their generated stubs): known, never written.
    var external: Set<String> = []

    /// An imported framework's generated stub: a WKWebView is a UIView, with a UIView's initializers.
    func addExternal(file: SourceFileSyntax) {
        let own = (types, typeOrder, extensions, bySimpleName)
        types = [:]
        for decl in flatten(file.statements.compactMap { $0.item.as(DeclSyntax.self) }) where !decl.is(ExtensionDeclSyntax.self) { add(decl, owner: nil) }
        let theirs = types
        (types, typeOrder, extensions, bySimpleName) = own
        for (id, t) in theirs where types[id] == nil { types[id] = t; external.insert(id) }
    }

    /// Top-level and nested type ids by their last component, to resolve a name a signature uses.
    var bySimpleName: [String: [String]] = [:]

    /// The files synthesized from Objective-C headers (`<F>.synthesized.swift`), by their tree's root.
    var objectiveC: Set<SyntaxIdentifier> = []
    /// The types the framework's Swift interface declares (the synthesized one prints them again).
    var swiftTypes: Set<String> = []

    func add(file: SourceFileSyntax, objectiveC fromHeaders: Bool = false) {
        if fromHeaders { objectiveC.insert(file.id) }
        for decl in flatten(file.statements.compactMap { $0.item.as(DeclSyntax.self) }) { add(decl, owner: nil) }
        if !fromHeaders { swiftTypes.formUnion(types.keys) }
    }

    private func name(of decl: DeclSyntax) -> String? {
        if let d = decl.as(ClassDeclSyntax.self) { return d.name.text }
        if let d = decl.as(StructDeclSyntax.self) { return d.name.text }
        if let d = decl.as(EnumDeclSyntax.self) { return d.name.text }
        if let d = decl.as(ProtocolDeclSyntax.self) { return d.name.text }
        if let d = decl.as(ActorDeclSyntax.self) { return d.name.text }
        return nil
    }

    private func memberBlock(of decl: DeclSyntax) -> MemberBlockSyntax? {
        if let d = decl.as(ClassDeclSyntax.self) { return d.memberBlock }
        if let d = decl.as(StructDeclSyntax.self) { return d.memberBlock }
        if let d = decl.as(EnumDeclSyntax.self) { return d.memberBlock }
        if let d = decl.as(ProtocolDeclSyntax.self) { return d.memberBlock }
        if let d = decl.as(ActorDeclSyntax.self) { return d.memberBlock }
        if let d = decl.as(ExtensionDeclSyntax.self) { return d.memberBlock }
        return nil
    }

    /// The ids a member declares (a variable or a case list may declare several).
    func memberIDs(_ decl: DeclSyntax, owner: String?) -> [String] {
        let prefix = owner.map { "\($0)." } ?? ""
        if let f = decl.as(FunctionDeclSyntax.self) { return [prefix + selector(f.name.text, params(f.signature.parameterClause))] }
        if let i = decl.as(InitializerDeclSyntax.self) { return [prefix + selector("init", params(i.signature.parameterClause))] }
        if let s = decl.as(SubscriptDeclSyntax.self) { return [prefix + selector("subscript", params(s.parameterClause))] }
        if let v = decl.as(VariableDeclSyntax.self) {
            return v.bindings.compactMap { $0.pattern.as(IdentifierPatternSyntax.self).map { prefix + $0.identifier.text } }
        }
        if let c = decl.as(EnumCaseDeclSyntax.self) { return c.elements.map { prefix + $0.name.text } }
        if let t = decl.as(TypeAliasDeclSyntax.self) { return [prefix + t.name.text] }
        if let a = decl.as(AssociatedTypeDeclSyntax.self) { return [prefix + a.name.text] }
        return []
    }

    private func add(_ decl: DeclSyntax, owner: String?) {
        if let ext = decl.as(ExtensionDeclSyntax.self) {
            let extended = simpleName(ext.extendedType.trimmedDescription)
            let entry = StubDecl(id: extended, node: decl, owner: nil)
            entry.extended = extended
            for member in flatten(ext.memberBlock.members.map(\.decl)) {
                if let n = name(of: member) { add(member, owner: extended); _ = n; continue }
                // (A placeholder the interface printer could not write, `<#...#>`, is no declaration.)
                if member.hasError { continue }
                for id in memberIDs(member, owner: extended) { entry.members.append(StubDecl(id: id, node: member, owner: extended)) }
            }
            extensions.append(entry)
            return
        }
        if let n = name(of: decl), let block = memberBlock(of: decl) {
            let id = owner.map { "\($0).\(n)" } ?? n
            let entry = StubDecl(id: id, node: decl, owner: owner)
            if types[id] == nil { typeOrder.append(id) }
            types[id] = entry
            bySimpleName[n, default: []].append(id)
            for member in flatten(block.members.map(\.decl)) {
                if name(of: member) != nil { add(member, owner: id); continue }
                if member.hasError { continue }
                for mid in memberIDs(member, owner: id) { entry.members.append(StubDecl(id: mid, node: member, owner: id)) }
            }
            return
        }
        // A top-level function, variable or typealias.
        if owner == nil, !decl.hasError, let id = memberIDs(decl, owner: nil).first {
            let entry = StubDecl(id: "", node: decl, owner: nil)
            entry.extended = nil
            entry.members = [StubDecl(id: id, node: decl, owner: nil)]
            extensions.append(entry)
        }
    }

    /// The type a name resolves to, seen from inside `scope` (nested names first, as Swift resolves).
    func resolve(_ name: String, from scope: String?) -> String? {
        var s = scope
        while let current = s {
            if types["\(current).\(name)"] != nil { return "\(current).\(name)" }
            s = current.contains(".") ? String(current[..<current.lastIndex(of: ".")!]) : nil
        }
        if types[name] != nil { return name }
        // Written with its module (`UIKit.UIShadowProperties`).
        if let dot = name.firstIndex(of: ".") { let rest = String(name[name.index(after: dot)...]); if types[rest] != nil { return rest } }
        return nil
    }
}

/// Every type name a piece of syntax mentions (`UIFont.TextStyle` gives both components joined).
final class TypeNames: SyntaxVisitor {
    var names: [String] = []
    init() { super.init(viewMode: .sourceAccurate) }
    override func visit(_ node: IdentifierTypeSyntax) -> SyntaxVisitorContinueKind { names.append(node.name.text); return .visitChildren }
    override func visit(_ node: MemberTypeSyntax) -> SyntaxVisitorContinueKind { names.append(Self.plain(TypeSyntax(node))); return .visitChildren }
    /// `UIKit.UITableViewDiffableDataSource<S, I>.CellProvider` without what it is generic over.
    private static func plain(_ type: TypeSyntax) -> String {
        if let m = type.as(MemberTypeSyntax.self) { return plain(m.baseType) + "." + m.name.text }
        return type.as(IdentifierTypeSyntax.self)?.name.text ?? type.trimmedDescription
    }
    override func visit(_ node: CodeBlockSyntax) -> SyntaxVisitorContinueKind { .skipChildren }
}

/// The stdlib's and Foundation's protocols and base classes a stub type may keep in its inheritance
/// clause on Linux; anything else Apple's that is not generated is left out (NSCoding, NSCopying…).
let portableInheritance: Set<String> = [
    "NSObject", "Equatable", "Hashable", "Comparable", "RawRepresentable", "OptionSet", "SetAlgebra", "Sendable",
    "CaseIterable", "Codable", "Encodable", "Decodable", "Error", "Identifiable", "CustomStringConvertible",
    "CustomDebugStringConvertible", "Sequence", "Collection", "BidirectionalCollection", "RandomAccessCollection",
    "IteratorProtocol", "ExpressibleByStringLiteral", "ExpressibleByIntegerLiteral", "ExpressibleByArrayLiteral",
    "ExpressibleByDictionaryLiteral", "ExpressibleByFloatLiteral", "ExpressibleByBooleanLiteral", "AnyObject",
    "Int", "Int8", "Int16", "Int32", "Int64", "UInt", "UInt8", "UInt16", "UInt32", "UInt64", "String", "Double",
    "Float", "Character", "Actor", "LocalizedError", "BitwiseCopyable", "Copyable", "Escapable",
]

/// The attributes a stub keeps; the rest are Objective-C's, ABI's or optimisation's (@objc,
/// @_originallyDefinedIn, @inlinable…) and mean nothing to a stub on Linux.
let keptAttributes: Set<String> = [
    "available", "MainActor", "discardableResult", "propertyWrapper", "resultBuilder", "dynamicMemberLookup",
    "dynamicCallable", "preconcurrency", "Sendable", "escaping", "autoclosure", "unchecked", "frozen",
]

final class StubWriter {
    let index: StubIndex
    let framework: String
    var kept: Set<String> = []
    var keptTypes: Set<String> = []
    let dropped: Set<String>
    /// The generated frameworks this one's interface imports (UIKit for GameKit).
    var imports: [String] = []
    /// The generated frameworks it re-exports (AVFAudio for AVFoundation).
    var exports: [String] = []
    var lines: [String] = []
    /// id → the lines (1-based, inclusive) it was written on, for generate.mjs's loop.
    var map: [[String: AnyCodable]] = []

    init(index: StubIndex, framework: String, used: Set<String>, dropped: Set<String>) {
        self.index = index
        self.framework = framework
        self.dropped = dropped
        select(used)
    }

    // MARK: Selection

    private func members(of typeID: String) -> [StubDecl] {
        (index.types[typeID]?.members ?? []) + index.extensions.filter { $0.extended == typeID }.flatMap(\.members)
    }

    private func superclass(of typeID: String) -> String? {
        guard let c = index.types[typeID]?.node.as(ClassDeclSyntax.self), let first = c.inheritanceClause?.inheritedTypes.first else { return nil }
        let name = simpleName(first.type.trimmedDescription)
        guard let id = index.resolve(name, from: index.types[typeID]?.owner), index.types[id]?.node.kind == .classDecl else { return nil }
        return id
    }

    private func referenced(_ node: some SyntaxProtocol, scope: String?) -> [String] {
        let names = TypeNames(); names.walk(node)
        return names.names.compactMap { index.resolve($0, from: scope) }
    }

    /// The type aliases a declaration names: a member's (`UIAlertAction.Handler`, or `Handler` inside its
    /// type) or a top-level one (`UITrait`), by id.
    private lazy var aliases: Set<String> = {
        var out = Set<String>()
        for entry in index.types.values + index.extensions { for m in entry.members where m.node.is(TypeAliasDeclSyntax.self) { out.insert(m.id) } }
        return out
    }()
    private func keepAliases(_ m: StubDecl) {
        let names = TypeNames(); names.walk(m.node)
        for name in names.names {
            var scope = m.owner
            var ids = [name]
            if name.hasPrefix(framework + ".") { ids.append(String(name.dropFirst(framework.count + 1))) }
            while let s = scope { ids.append("\(s).\(name)"); scope = s.contains(".") ? String(s[..<s.lastIndex(of: ".")!]) : nil }
            for id in ids where aliases.contains(id) { keep(id) }
        }
    }

    /// What a type cannot do without whatever the apps write: its equality and its hash, a property
    /// wrapper's value.
    private static let essential: Set<String> = ["hash(into:)", "hashValue", "wrappedValue", "projectedValue", "subscript(_enclosingInstance:wrapped:storage:)"]

    private func keepType(_ id: String) {
        guard !dropped.contains(id), keptTypes.insert(id).inserted else { return }
        let entry = index.types[id]
        if let owner = entry?.owner { keepType(owner) }
        // An enum is all its cases: a switch over it must be able to be exhaustive. Associated types, too.
        for member in entry?.members ?? [] where member.node.kind == .enumCaseDecl || member.node.kind == .associatedTypeDecl {
            keep(member.id)
        }
        if let node = entry?.node {
            for header in inheritance(of: node) { for t in referenced(header, scope: entry?.owner) { keepType(t) } }
            if let c = node.as(ClassDeclSyntax.self), let g = c.genericWhereClause { for t in referenced(g, scope: id) { keepType(t) } }
        }
    }

    private func keep(_ id: String) { if !dropped.contains(id) { kept.insert(id) } }

    private func inheritance(of node: DeclSyntax) -> [InheritanceClauseSyntax] {
        [node.as(ClassDeclSyntax.self)?.inheritanceClause, node.as(StructDeclSyntax.self)?.inheritanceClause,
         node.as(EnumDeclSyntax.self)?.inheritanceClause, node.as(ProtocolDeclSyntax.self)?.inheritanceClause,
         node.as(ActorDeclSyntax.self)?.inheritanceClause].compactMap { $0 }
    }

    private func select(_ used: Set<String>) {
        for id in index.external { keptTypes.insert(id); for m in index.types[id]?.members ?? [] { kept.insert(m.id) } }
        for id in used where index.types[id] != nil { keepType(id) }
        for entry in index.types.values { for m in entry.members where used.contains(m.id) { keep(m.id) } }
        for entry in index.extensions { for m in entry.members where used.contains(m.id) { keep(m.id) } }
        // A used method's overloads (impactOccurred() and impactOccurred(intensity:)): an app that calls
        // one form calls the others as readily, and the mined apps cannot speak for each.
        let usedBases = Set(kept.filter { $0.contains("(") && !$0.contains(".init(") }.map { $0.prefix { $0 != "(" } })
        for entry in index.types.values + index.extensions {
            for m in entry.members where m.node.is(FunctionDeclSyntax.self) && usedBases.contains(m.id.prefix { $0 != "(" }) { keep(m.id) }
        }
        // To a fixed point: the types a kept declaration names, the owners of kept members, superclasses,
        // and the members a kept `override` overrides.
        var before = -1
        while before != kept.count + keptTypes.count {
            before = kept.count + keptTypes.count
            for entry in index.types.values + index.extensions {
                for m in entry.members where kept.contains(m.id) {
                    if let owner = m.owner, index.types[owner] != nil { keepType(owner) }
                    for t in referenced(m.node, scope: m.owner) { keepType(t) }
                    keepAliases(m)
                }
            }
            for id in keptTypes { if let s = superclass(of: id) { keepType(s) } }
            // A struct's fields are all written (writeType): their types with them.
            for id in keptTypes where index.types[id]?.node.kind == .structDecl && rawType(id) == nil {
                for m in index.types[id]?.members ?? [] where isStoredField(m) { keep(m.id) }
            }
            for id in keptTypes { for m in members(of: id) {
                let name = String(m.id.dropFirst(id.count + 1))
                if Self.essential.contains(name) || name.hasPrefix("==(") || name.hasPrefix("<(") { keep(m.id) }
            } }
            // A kept type's constants of its own type (AVAudioSession.Category.playback, an option set's
            // options): the values an app passes where the type is asked for.
            for id in keptTypes {
                let simple = id.split(separator: ".").last.map(String.init) ?? id
                for m in members(of: id) {
                    guard let v = m.node.as(VariableDeclSyntax.self), hasModifier(m.node, "static") || hasModifier(m.node, "class"),
                          let type = v.bindings.first?.typeAnnotation?.type.trimmedDescription,
                          type == simple || type == id || type == "Self" else { continue }
                    keep(m.id)
                }
            }
            // A kept protocol is whole: an empty one lets a conforming type compile but answers nothing
            // (UIAppearance without appearance()).
            for id in keptTypes where index.types[id]?.node.kind == .protocolDecl {
                for r in index.types[id]?.members ?? [] { keep(r.id) }
            }
            // A kept conformance: the members that satisfy the protocol's kept requirements, in the type
            // or its superclasses.
            for id in keptTypes {
                guard let node = index.types[id]?.node else { continue }
                for clause in inheritance(of: node) {
                    for inherited in clause.inheritedTypes {
                        let name = simpleName(inherited.type.trimmedDescription.replacingOccurrences(of: "@unchecked ", with: ""))
                        guard let p = index.resolve(name, from: index.types[id]?.owner), index.types[p]?.node.kind == .protocolDecl,
                              keptTypes.contains(p), !dropped.contains("\(id): \(name)") else { continue }
                        for r in members(of: p) where kept.contains(r.id) {
                            let suffix = String(r.id.dropFirst(p.count))
                            var c: String? = id
                            while let cur = c {
                                if members(of: cur).contains(where: { $0.id == cur + suffix }) { keep(cur + suffix); break }
                                c = superclass(of: cur)
                            }
                        }
                    }
                }
            }
            for id in keptTypes {
                for m in members(of: id) where kept.contains(m.id) && hasModifier(m.node, "override") {
                    var s = superclass(of: id)
                    let suffix = String(m.id.dropFirst(id.count))
                    while let sup = s { if members(of: sup).contains(where: { $0.id == sup + suffix }) { keep(sup + suffix); break }; s = superclass(of: sup) }
                }
            }
        }
    }

    // MARK: Writing

    private func hasModifier(_ node: DeclSyntax, _ name: String) -> Bool {
        modifiers(node)?.contains { $0.name.text == name } ?? false
    }

    private func modifiers(_ node: DeclSyntax) -> DeclModifierListSyntax? {
        if let d = node.as(FunctionDeclSyntax.self) { return d.modifiers }
        if let d = node.as(InitializerDeclSyntax.self) { return d.modifiers }
        if let d = node.as(VariableDeclSyntax.self) { return d.modifiers }
        if let d = node.as(SubscriptDeclSyntax.self) { return d.modifiers }
        if let d = node.as(ClassDeclSyntax.self) { return d.modifiers }
        if let d = node.as(StructDeclSyntax.self) { return d.modifiers }
        if let d = node.as(EnumDeclSyntax.self) { return d.modifiers }
        if let d = node.as(ProtocolDeclSyntax.self) { return d.modifiers }
        if let d = node.as(TypeAliasDeclSyntax.self) { return d.modifiers }
        return nil
    }

    private func attributes(_ list: AttributeListSyntax?, of decl: (any DeclSyntaxProtocol)? = nil) -> String {
        guard let list else { return "" }
        var out: [String] = []
        for element in list {
            guard case let .attribute(a) = element else { continue }
            let name = a.attributeName.trimmedDescription
            guard keptAttributes.contains(name) else { continue }
            // Linux has no version of iOS: what stays is what holds everywhere (`*, unavailable`).
            if name == "available", let first = a.arguments?.trimmedDescription, !first.hasPrefix("*"), !first.hasPrefix("swift") { continue }
            // Objective-C's main-actor annotation (NS_SWIFT_UI_ACTOR) is imported as @preconcurrency:
            // a Swift 5 app calls UIKit's main-actor API from a nonisolated context with a warning,
            // not an error. The synthesized interface prints the attribute alone.
            if name == "MainActor", index.objectiveC.contains(list.root.id),
               !list.contains(where: { $0.as(AttributeSyntax.self)?.attributeName.trimmedDescription == "preconcurrency" }) {
                out.append("@preconcurrency")
            }
            out.append(a.trimmedDescription)
        }
        // So is a block of Objective-C's that may run anywhere: what a Swift 5 app does in it is its own affair.
        if let decl, index.objectiveC.contains(list.root.id), decl.trimmedDescription.contains("@Sendable"), !out.contains("@preconcurrency") {
            out.insert("@preconcurrency", at: 0)
        }
        return out.isEmpty ? "" : out.joined(separator: " ") + " "
    }

    /// The modifiers kept, `drop` left out (`optional`, `dynamic`, `@objc`'s kin always are).
    /// Writing a protocol's default implementation: it is public, as the protocol is.
    private var publicDefault = false
    /// Writing a protocol's requirement as a class's own method.
    private var openRequirement = false
    private var inRequirement = false

    /// Writing a member that overrides one of a superclass's: it says so.
    private var addOverride = false

    private func modifierText(_ list: DeclModifierListSyntax?, drop: Set<String> = [], add: [String] = []) -> String {
        var add = add
        if addOverride, !add.contains("override") { add.append("override") }
        if openRequirement { add.insert("open", at: 0) }
        if publicDefault, !(list ?? []).contains(where: { ["public", "open"].contains($0.name.text) }) { add.insert("public", at: 0) }
        let always: Set<String> = ["optional", "dynamic", "required" /* re-added where it must */]
        // A protocol's property is not weak.
        let drop = inRequirement ? drop.union(["weak"]) : drop
        var out = (list ?? []).filter { !always.contains($0.name.text) && !drop.contains($0.name.text) }.map(\.trimmedDescription)
        for a in add where !out.contains(a) { out.insert(a, at: a == "override" || a == "convenience" ? out.count : 0) }
        // `required` back where the interface said it (inits only call this with it kept).
        if let list, list.contains(where: { $0.name.text == "required" }), !drop.contains("required"), !out.contains("required") { out.append("required") }
        return out.isEmpty ? "" : out.joined(separator: " ") + " "
    }

    /// What is written already, by signature: the overlay and the synthesized interface may both print a
    /// declaration, in a type or in an extension of it.
    private var written = Set<String>()
    private var writtenIDs = Set<String>()

    /// Extensions a type needs, written after the top-level type it is in (Swift wants them at file scope).
    private var fileScope: [String] = []

    // (A declaration printed over several lines is as many lines: the map tells the generator which ones do not compile.)
    private func emit(_ line: String, _ depth: Int) { for (n, l) in line.split(separator: "\n", omittingEmptySubsequences: false).enumerated() { lines.append((n == 0 ? String(repeating: "    ", count: depth) : "") + l) } }

    private func record(_ id: String, from: Int) { map.append(["id": .string(id), "from": .int(from), "to": .int(lines.count)]) }

    private func storedValues(_ typeID: String) -> Bool {
        // The root of the generated classes holds the values set on an object; its subclasses inherit them.
        index.types[typeID]?.node.kind == .classDecl
    }

    private func isRootClass(_ typeID: String) -> Bool { storedValues(typeID) && superclass(of: typeID) == nil }

    /// A field of a type only the app has (`ActivityContent<State>.state`), which the type's own initializer is given: it
    /// has no empty value, and one is not asked for.
    private func isGiven(_ m: StubDecl) -> Bool {
        guard let owner = m.owner, let entry = index.types[owner], let type = entry.node.as(StructDeclSyntax.self), let generics = type.genericParameterClause,
              let field = m.node.as(VariableDeclSyntax.self)?.bindings.first?.typeAnnotation?.type.trimmedDescription, isStoredField(m) else { return false }
        return generics.parameters.contains { $0.name.text == field } && entry.members.contains { $0.node.kind == .initializerDecl && kept.contains($0.id) }
    }

    private func ownerKind(_ owner: String?) -> SyntaxKind? { owner.flatMap { index.types[$0]?.node.kind } }

    /// A member, written with a stub body. `inExtension`: written in an extension of `owner`.
    /// Whether a class member re-declares one a kept superclass has (the interfaces do not always say
    /// `override`).
    private func overrides(_ m: StubDecl) -> Bool {
        guard let owner = m.owner, index.types[owner]?.node.kind == .classDecl, !hasModifier(m.node, "override"),
              m.node.kind == .functionDecl || m.node.kind == .variableDecl || m.node.kind == .initializerDecl else { return false }
        // An initializer overrides a designated one of the superclass; init(coder:) is `required` instead.
        let isInit = m.node.kind == .initializerDecl
        if isInit, m.id.hasSuffix(".init(coder:)") || hasModifier(m.node, "convenience") { return false }
        let suffix = String(m.id.dropFirst(owner.count))
        var s = superclass(of: owner)
        while let sup = s {
            if members(of: sup).contains(where: { $0.id == sup + suffix && kept.contains($0.id) && !dropped.contains($0.id) && !(isInit && hasModifier($0.node, "convenience")) }) { return true }
            s = superclass(of: sup)
        }
        return false
    }

    private func write(member m: StubDecl, depth: Int, inProtocol: Bool, inExtension: Bool, defaultImplementation: Bool = false) {
        writtenIDs.insert(m.id)
        let start = lines.count + 1
        publicDefault = defaultImplementation
        inRequirement = inProtocol || defaultImplementation
        defer { inRequirement = false }
        addOverride = !inExtension && overrides(m)
        defer { addOverride = false }
        defer { publicDefault = false }
        let symbol = "\"\(framework).\(m.id)\""
        let ownerIsClass = ownerKind(m.owner) == .classDecl || (m.owner != nil && index.types[m.owner!] == nil && inExtension && isLikelyClass(m.owner!))
        if let f = m.node.as(FunctionDeclSyntax.self) {
            let header = "\(attributes(f.attributes, of: f))\(modifierText(f.modifiers))func \(f.name.text)\(f.genericParameterClause?.trimmedDescription ?? "")\(f.signature.trimmedDescription)\(f.genericWhereClause.map { " " + $0.trimmedDescription } ?? "")"
            if inProtocol && !defaultImplementation {
                // Objective-C's nullable arguments are printed with defaults, which a protocol cannot have.
                let parameters = f.signature.parameterClause.parameters.map { $0.with(\.defaultValue, nil).with(\.trailingComma, nil).trimmedDescription }
                emit("\(attributes(f.attributes, of: f))\(modifierText(f.modifiers))func \(f.name.text)\(f.genericParameterClause?.trimmedDescription ?? "")(\(parameters.joined(separator: ", ")))\(f.signature.effectSpecifiers.map { " " + $0.trimmedDescription } ?? "")\(f.signature.returnClause.map { " " + $0.trimmedDescription } ?? "")\(f.genericWhereClause.map { " " + $0.trimmedDescription } ?? "")", depth)
            } else {
                let returns = f.signature.returnClause?.type.trimmedDescription
                let body: String
                let isStatic = f.modifiers.contains { ["static", "class"].contains($0.name.text) }
                let args = arguments(f.signature.parameterClause, withSelf: !isStatic && m.owner != nil && !inProtocol)
                switch returns {
                case nil, "Void", "()": body = "{ Behaviour.call(\(symbol), \(args)) }"
                case "Never": body = "{ Stub.unanswered(\(symbol)) }"
                // An image renderer's actions are run before it returns: Behaviour may have them that long.
                case let some? where m.id.hasPrefix("UIGraphicsImageRenderer.") && f.signature.parameterClause.parameters.last?.firstName.text == "actions":
                    body = "{ withoutActuallyEscaping(actions) { actions in Stub.answer(Behaviour.value(\(symbol), \(args.replacingOccurrences(of: "\"<closure>\"", with: "actions"))) as Any?, \(symbol)) as \(some) } }"
                // A view modifier of the framework's leaves its view as it is; any other view is empty.
                case let some? where some.hasPrefix("some ") && some.hasSuffix("View"): body = m.owner == "View" ? "{ self }" : "{ EmptyView() }"
                case _ where f.name.text == "==":
                    // Two values are equal as what they hold: an empty answer would make any two differ.
                    body = "{ Stub.equal(Behaviour.value(\(symbol), \(args)), \(args)) }"
                // What may fail does, where nothing answers it.
                case _ where f.signature.effectSpecifiers?.trimmedDescription.contains("throws") == true && f.signature.effectSpecifiers?.trimmedDescription.contains("rethrows") == false:
                    body = "{ try Stub.attempt(Behaviour.value(\(symbol), \(args)), \(symbol)) }"
                default: body = "{ Stub.answer(Behaviour.value(\(symbol), \(args)), \(symbol)) }"
                }
                emit("\(header) \(body)", depth)
            }
        } else if let i = m.node.as(InitializerDeclSyntax.self) {
            let isConvenience = i.modifiers.contains { $0.name.text == "convenience" } || (ownerIsClass && inExtension)
            let isCoder = ownerIsClass && !inExtension && m.id.hasSuffix(".init(coder:)")
            let header = "\(attributes(i.attributes, of: i))\(modifierText(i.modifiers, drop: isCoder ? ["override"] : [], add: isConvenience && ownerIsClass ? ["convenience"] : (isCoder ? ["required"] : [])))init\(i.optionalMark?.text ?? "")\(i.genericParameterClause?.trimmedDescription ?? "")\(i.signature.trimmedDescription)\(i.genericWhereClause.map { " " + $0.trimmedDescription } ?? "")"
            if inProtocol && !defaultImplementation { emit(header, depth) } else {
                let body: String
                let args = arguments(i.signature.parameterClause, withSelf: true)
                let stores = ownerIsClass ? storedArguments(i, owner: m.owner!) : ""
                if ownerIsClass, !stores.isEmpty {
                    body = isConvenience ? "{ \(selfInit(m.owner!));\(stores) Behaviour.call(\(symbol), \(args)) }" : (superclassText(m.owner!) != nil ? "{ \(superInit(m.owner!));\(stores) Behaviour.call(\(symbol), \(args)) }" : "{\(stores) Behaviour.call(\(symbol), \(args)) }")
                } else if ownerIsClass { body = isConvenience ? "{ \(selfInit(m.owner!)); Behaviour.call(\(symbol), \(args)) }" : (superclassText(m.owner!) != nil ? "{ \(superInit(m.owner!)); Behaviour.call(\(symbol), \(args)) }" : "{ Behaviour.call(\(symbol), \(args)) }") }
                else if let owner = m.owner, let raw = rawType(owner) {
                    let ps = i.signature.parameterClause.parameters
                    if ps.count == 1, ps.first!.type.trimmedDescription == raw {
                        body = "{ self.init(rawValue: \(ps.first!.secondName?.text ?? ps.first!.firstName.text)) }"
                    } else { body = "{ self.init(rawValue: Stub.value(\(symbol))) }" }
                }
                else if ownerKind(m.owner) == .structDecl && !inExtension { body = "{\(assignments(i, owner: m.owner!))}" }
                else { body = "{ self = Stub.answer(Behaviour.value(\(symbol), \(arguments(i.signature.parameterClause, withSelf: false))), \(symbol)) }" }
                emit("\(header) \(body)", depth)
            }
        } else if let v = m.node.as(VariableDeclSyntax.self) {
            guard let binding = v.bindings.first, let name = binding.pattern.as(IdentifierPatternSyntax.self)?.identifier.text,
                  let type = binding.typeAnnotation?.type.trimmedDescription else { return }
            let isStatic = v.modifiers.contains { ["static", "class"].contains($0.name.text) }
            let accessors = binding.accessorBlock?.trimmedDescription ?? ""
            let settable = (accessors.isEmpty && v.bindingSpecifier.text == "var") || accessors.contains("set")
            if type.hasPrefix("some "), type.hasSuffix("View") {
                emit("\(attributes(v.attributes, of: v))\(modifierText(v.modifiers))var \(name): \(type) { EmptyView() }", depth)
            } else if inProtocol && !defaultImplementation {
                emit("\(attributes(v.attributes, of: v))\(modifierText(v.modifiers))var \(name): \(type) { get\(settable ? " set" : "") }", depth)
            } else if let owner = m.owner, let raw = rawType(owner), let value = constant(m, typeID: owner, raw: raw) {
                emit("\(attributes(v.attributes, of: v))\(modifierText(v.modifiers, drop: ["final"]))var \(name): \(type) { \(value) }", depth)
            } else if ownerKind(m.owner) == .structDecl && !inExtension && !isStatic && accessors.isEmpty {
                // A C struct's field: stored, as it is on iOS.
                emit("\(attributes(v.attributes, of: v))\(modifierText(v.modifiers))var \(name): \(type)\(isGiven(m) ? "" : " = Stub.value(\(symbol))")", depth)
            } else {
                let mods = modifierText(v.modifiers, drop: ["weak", "unowned", "lazy", "final"].reduce(into: Set<String>()) { $0.insert($1) })
                let key = "\"\(m.id)\""
                let store: String? = isStatic ? "Stub.statics" : (ownerKind(m.owner) == .classDecl ? "_stubValues" : nil)
                let me = isStatic || m.owner == nil ? "[]" : "[self]"
                let get = store.map { "\($0).get(\(key), \(symbol), Behaviour.value(\(symbol), \(me)))" } ?? "Stub.answer(Behaviour.value(\(symbol), \(me)), \(symbol))"
                let witness = "Behaviour.call(\"\(framework).\(m.id)=\", \(me == "[]" ? "[newValue]" : "[self, newValue]"))"
                let set = store.map { " set { \($0).set(\(key), newValue); \(witness) }" } ?? " set { \(witness) }"
                emit("\(attributes(v.attributes, of: v))\(mods)var \(name): \(type) { get { \(get) }\(settable ? set : "") }", depth)
            }
        } else if let s = m.node.as(SubscriptDeclSyntax.self) {
            let header = "\(attributes(s.attributes))\(modifierText(s.modifiers))subscript\(s.genericParameterClause?.trimmedDescription ?? "")\(s.parameterClause.trimmedDescription) \(s.returnClause.trimmedDescription)\(s.genericWhereClause.map { " " + $0.trimmedDescription } ?? "")"
            let settable = s.accessorBlock?.trimmedDescription.contains("set") ?? false
            if inProtocol && !defaultImplementation { emit("\(header) { get\(settable ? " set" : "") }", depth) }
            else { emit("\(header) { get { Stub.value(\(symbol)) }\(settable ? " set {}" : "") }", depth) }
        } else if let c = m.node.as(EnumCaseDeclSyntax.self) {
            // One element of a case list per id: the list is written once, for its first element.
            guard c.elements.first.map({ "\(m.owner.map { "\($0)." } ?? "")\($0.name.text)" }) == m.id else { return }
            emit("\(attributes(c.attributes))case \(c.elements.trimmedDescription)", depth)
        } else if let t = m.node.as(TypeAliasDeclSyntax.self) {
            emit("\(attributes(t.attributes.filter { $0.as(AttributeSyntax.self)?.attributeName.trimmedDescription == "available" }))\(modifierText(t.modifiers))typealias \(t.name.text)\(t.genericParameterClause?.trimmedDescription ?? "") \(t.initializer.trimmedDescription)", depth)
        } else if let a = m.node.as(AssociatedTypeDeclSyntax.self) {
            if inExtension { return }
            emit(a.trimmedDescription, depth)
        } else { return }
        record(m.id, from: start)
    }

    /// A function's arguments as the stub hands them to Behaviour: `[a, b]` (a closure that may not
    /// escape is left out, as "<closure>": it cannot be kept).
    private func arguments(_ clause: FunctionParameterClauseSyntax, withSelf: Bool) -> String {
        var out: [String] = withSelf ? ["self"] : []
        for p in clause.parameters {
            let name = p.secondName?.text ?? p.firstName.text
            let type = p.type.trimmedDescription
            let escapes = type.contains("@escaping") || type.hasSuffix("?") || type.hasPrefix("Optional<") || type.hasSuffix(")?") 
            if (type.contains("->") && !escapes) || p.type.as(AttributedTypeSyntax.self)?.attributes.contains(where: { $0.trimmedDescription == "@autoclosure" }) == true
                || type.contains("~Copyable") || type.hasPrefix("inout ") && type.contains("->") {
                out.append("\"<closure>\""); continue
            }
            out.append(name == "_" ? "\"_\"" : name)
        }
        return "[" + out.joined(separator: ", ") + "]"
    }

    /// An initializer's arguments kept as the properties they are named after (`init(identifier:content:)`
    /// sets `identifier` and `content`), when the class or a superclass has one of that type.
    private func storedArguments(_ i: InitializerDeclSyntax, owner: String) -> String {
        var out = ""
        for p in i.signature.parameterClause.parameters {
            let label = p.firstName.text == "_" ? (p.secondName?.text ?? "") : p.firstName.text
            let local = p.secondName?.text ?? p.firstName.text
            guard !label.isEmpty, local != "_" else { continue }
            let type = p.type.trimmedDescription
            var c: String? = owner
            search: while let cur = c {
                for v in members(of: cur) where v.id == "\(cur).\(label)" && kept.contains(v.id) && !dropped.contains(v.id) {
                    guard let decl = v.node.as(VariableDeclSyntax.self), !decl.modifiers.contains(where: { ["static", "class"].contains($0.name.text) }),
                          let vt = decl.bindings.first?.typeAnnotation?.type.trimmedDescription, vt == type || vt == type + "?" || vt == "\(type)!" else { continue }
                    out += " _stubValues.set(\"\(v.id)\", \(local) as \(vt));"
                    break search
                }
                c = superclass(of: cur)
            }
        }
        return out
    }

    /// The same for a struct's initializer (`UIEdgeInsets(top:left:bottom:right:)`): the stored properties
    /// its arguments are named after.
    private func assignments(_ i: InitializerDeclSyntax, owner: String) -> String {
        i.signature.parameterClause.parameters.compactMap { p in
            let local = (p.secondName ?? p.firstName).text
            guard let v = members(of: owner).first(where: { $0.id == "\(owner).\(p.firstName.text)" && kept.contains($0.id) && !dropped.contains($0.id) })?.node.as(VariableDeclSyntax.self),
                  !v.modifiers.contains(where: { $0.name.text == "static" }), let binding = v.bindings.first, binding.accessorBlock == nil,
                  binding.typeAnnotation?.type.trimmedDescription == p.type.trimmedDescription else { return nil }
            return " self.\(p.firstName.text) = \(local) "
        }.joined(separator: ";")
    }

    /// An extended type that is not generated: a class if it is named as Foundation's classes are.
    private func isLikelyClass(_ id: String) -> Bool { id.hasPrefix("NS") && !id.contains(".") }

    /// A declaration's text without its attributes: what tells two printings of one declaration apart.
    func signatureKey(_ m: StubDecl) -> String {
        var node = m.node
        if let f = node.as(FunctionDeclSyntax.self) { node = DeclSyntax(f.with(\.attributes, []).with(\.body, nil)) }
        if let i = node.as(InitializerDeclSyntax.self) { node = DeclSyntax(i.with(\.attributes, []).with(\.body, nil)) }
        if let v = node.as(VariableDeclSyntax.self) { node = DeclSyntax(v.with(\.attributes, [])) }
        if node.is(TypeAliasDeclSyntax.self) { return m.id }
        var text = node.trimmedDescription.replacingOccurrences(of: " ", with: "").replacingOccurrences(of: "\n", with: "")
        for module in [framework, "Swift", "Foundation", "CoreFoundation", "ObjectiveC"] { text = text.replacingOccurrences(of: "\(module).", with: "") }
        return m.id + "|" + text
    }

    /// Whether a conformance of `typeID` to `name` was dropped: to it, or to a protocol it refines.
    func droppedConformance(_ typeID: String, _ name: String, scope: String?, depth: Int = 0) -> Bool {
        if dropped.contains("\(typeID): \(name)") { return true }
        guard depth < 8, let p = index.resolve(name, from: scope), let node = index.types[p]?.node, node.kind == .protocolDecl else { return false }
        for clause in inheritance(of: node) {
            for inherited in clause.inheritedTypes where droppedConformance(typeID, simpleName(inherited.type.trimmedDescription), scope: index.types[p]?.owner, depth: depth + 1) {
                return true
            }
        }
        return false
    }

    /// Whether a class's interface declares a kept init() that is failable or throws: the stub's own
    /// designated initializer is then init(_stub:).
    func ownInit(_ id: String) -> Bool {
        members(of: id).contains { m in
            guard m.id == "\(id).init()", kept.contains(m.id), let i = m.node.as(InitializerDeclSyntax.self) else { return false }
            return i.optionalMark != nil || i.signature.effectSpecifiers?.throwsClause != nil
        }
    }

    /// Whether a type, or one it is nested in, is generic: its name alone does not name a type.
    func isGeneric(_ id: String) -> Bool {
        guard let entry = index.types[id] else { return false }
        let own = entry.node.as(StructDeclSyntax.self)?.genericParameterClause ?? entry.node.as(ClassDeclSyntax.self)?.genericParameterClause ?? entry.node.as(EnumDeclSyntax.self)?.genericParameterClause
        return own != nil || entry.owner.map(isGeneric) ?? false
    }

    /// Whether a class adds no designated initializer to its (written) superclass's: it then writes none,
    /// not even init(), and inherits them all, as in Objective-C (UIGraphicsPDFRenderer(bounds:)).
    func inheritsInits(_ id: String) -> Bool {
        guard let sup = superclass(of: id), !ownInit(id), !ownInit(sup) else { return false }
        return !(index.types[id]?.members ?? []).contains { m in
            m.node.kind == .initializerDecl && kept.contains(m.id) && !dropped.contains(m.id) && m.id != "\(id).init()" && !hasModifier(m.node, "convenience")
        }
    }

    /// An Objective-C class keeps its superclasses' initializers though it adds its own (MKPolylineRenderer(overlay:) is
    /// MKOverlayRenderer's); a Swift one does not: they are written again, for the classes of this framework.
    func writeInheritedInits(_ id: String, depth: Int) {
        var written = Set(members(of: id).filter { kept.contains($0.id) && !dropped.contains($0.id) }.map { String($0.id.dropFirst(id.count)) })
        written.formUnion([".init()", ".init(coder:)"])
        var ancestor = superclass(of: id)
        while let sup = ancestor, !index.external.contains(sup) {
            for m in index.types[sup]?.members ?? [] {
                guard let i = m.node.as(InitializerDeclSyntax.self), kept.contains(m.id), !dropped.contains(m.id), i.optionalMark == nil,
                      i.genericParameterClause == nil, i.signature.effectSpecifiers == nil, !hasModifier(m.node, "convenience"), !hasModifier(m.node, "required"),
                      !i.attributes.trimmedDescription.contains("unavailable"), !i.signature.trimmedDescription.contains("->"),
                      written.insert(String(m.id.dropFirst(sup.count))).inserted else { continue }
                let passed = i.signature.parameterClause.parameters.map { p in
                    (p.firstName.text == "_" ? "" : "\(p.firstName.text): ") + (p.secondName?.text ?? p.firstName.text)
                }
                emit("\(attributes(i.attributes, of: i))public override init\(i.signature.trimmedDescription) { super.init(\(passed.joined(separator: ", "))) }", depth)
            }
            ancestor = superclass(of: sup)
        }
    }

    /// How a class's initializer calls its superclass's designated one.
    func superInit(_ id: String) -> String {
        (superclass(of: id).map(ownInit) ?? false) ? "super.init(_stub: ())" : "super.init()"
    }

    /// How a class's convenience initializer calls its own designated one.
    func selfInit(_ id: String) -> String { ownInit(id) ? "self.init(_stub: ())" : "self.init()" }

    /// Whether a superclass declares a kept init?(coder:).
    func codingAncestor(of id: String) -> InitializerDeclSyntax? {
        var s = superclass(of: id)
        while let sup = s {
            if let m = members(of: sup).first(where: { $0.id == "\(sup).init(coder:)" && kept.contains($0.id) && !dropped.contains($0.id) }) { return m.node.as(InitializerDeclSyntax.self) }
            s = superclass(of: sup)
        }
        return nil
    }

    /// A struct's raw value type, when it is RawRepresentable (an option set, a typed constant).
    func rawType(_ typeID: String) -> String? {
        guard let node = index.types[typeID]?.node, node.kind == .structDecl,
              let clause = inheritance(of: node).first else { return nil }
        let names = clause.inheritedTypes.map { simpleName($0.type.trimmedDescription.replacingOccurrences(of: "Swift.", with: "")) }
        guard names.contains("RawRepresentable") || names.contains("OptionSet") else { return nil }
        for m in members(of: typeID) where m.id == "\(typeID).init(rawValue:)" {
            if let i = m.node.as(InitializerDeclSyntax.self), let p = i.signature.parameterClause.parameters.first { return p.type.trimmedDescription }
        }
        return nil
    }

    func isStoredField(_ m: StubDecl) -> Bool {
        guard let v = m.node.as(VariableDeclSyntax.self) else { return false }
        return !v.modifiers.contains { ["static", "class"].contains($0.name.text) } && v.bindings.allSatisfy { $0.accessorBlock == nil }
    }

    /// A raw-value type's constant: distinct for each, in the interface's order (option sets one bit
    /// each, strings their name, numbers their rank). Not Apple's values: a stub has none.
    func constant(_ m: StubDecl, typeID: String, raw: String) -> String? {
        guard let v = m.node.as(VariableDeclSyntax.self), v.modifiers.contains(where: { $0.name.text == "static" }),
              let type = v.bindings.first?.typeAnnotation?.type.trimmedDescription,
              type == "Self" || simpleName(type) == typeID || simpleName(type) == String(typeID.split(separator: ".").last!),
              let name = v.bindings.first?.pattern.as(IdentifierPatternSyntax.self)?.identifier.text else { return nil }
        let constants = members(of: typeID).filter { c in
            guard let cv = c.node.as(VariableDeclSyntax.self), cv.modifiers.contains(where: { $0.name.text == "static" }) else { return false }
            let t = cv.bindings.first?.typeAnnotation?.type.trimmedDescription ?? ""
            return t == "Self" || simpleName(t) == typeID || simpleName(t) == String(typeID.split(separator: ".").last!)
        }
        let rank = constants.firstIndex { $0.id == m.id } ?? 0
        let isOptionSet = inheritance(of: index.types[typeID]!.node).first?.inheritedTypes.contains { $0.type.trimmedDescription.hasSuffix("OptionSet") } ?? false
        // The constant's name, not its spelling (`default`): the raw value is a value, not an identifier.
        if raw == "String" { return "\(typeID)(rawValue: \"\(name.trimmingCharacters(in: CharacterSet(charactersIn: "`")))\")" }
        return isOptionSet ? "\(typeID)(rawValue: 1 << \(rank))" : "\(typeID)(rawValue: \(rank + 1))"
    }

    private func superclassText(_ typeID: String) -> String? {
        guard let c = index.types[typeID]?.node.as(ClassDeclSyntax.self), let first = c.inheritanceClause?.inheritedTypes.first else { return nil }
        let name = simpleName(first.type.trimmedDescription)
        if superclass(of: typeID) != nil { return name }
        // NSObject's init() cannot be overridden by a failable one in Swift (Objective-C allows it):
        // a class whose init() is failable is a root class here.
        if name == "NSObject" { return ownInit(typeID) ? nil : name }
        return nil
    }

    /// What a framework's own views conform to, when it is generated with SwiftUI.
    private static let swiftUIProtocols: Set<String> = ["View", "ViewModifier", "DynamicProperty", "ButtonStyle", "Shape", "ShapeStyle", "Scene", "App"]

    private func inheritanceText(_ node: DeclSyntax, scope: String?, typeID: String) -> String {
        // Objective-C's protocols are of classes only: a property set through one does not copy it.
        // One that the Swift interface declares too is Swift's, which structures may conform to; and so is one with an
        // associated type, which Objective-C has none of, or a style's.
        let swifts = index.swiftTypes.contains(typeID) || node.trimmedDescription.contains("associatedtype ") || typeID.hasSuffix("GroupStyle")
        let ofClasses = node.kind == .protocolDecl && index.objectiveC.contains(node.root.id) && !swifts
        guard let clause = inheritance(of: node).first else { return ofClasses ? ": AnyObject" : "" }
        var out: [String] = []
        for (i, inherited) in clause.inheritedTypes.enumerated() {
            let text = inherited.type.trimmedDescription.replacingOccurrences(of: "\(framework).", with: "")
            let name = simpleName(text.replacingOccurrences(of: "@unchecked ", with: "").replacingOccurrences(of: "Swift.", with: ""))
            if droppedConformance(typeID, name, scope: scope) { continue }
            if name == "Error" { out.append("Swift.Error"); continue }
            if imports.contains("SwiftUI"), Self.swiftUIProtocols.contains(simpleName(text.replacingOccurrences(of: "SwiftUICore.", with: "SwiftUI."))) { out.append(text); continue }
            if let id = index.resolve(name, from: scope), keptTypes.contains(id), !dropped.contains(id) { out.append(text); continue }
            if name == "NSObject", node.kind == .classDecl, ownInit(typeID) { continue }
            if name == "NSObjectProtocol", node.kind == .protocolDecl { out.append("AnyObject"); continue }
            if portableInheritance.contains(name) || (i == 0 && node.kind == .enumDecl) { out.append(text) }
        }
        if ofClasses, !out.contains("AnyObject") { out.insert("AnyObject", at: 0) }
        return out.isEmpty ? "" : ": " + out.joined(separator: ", ")
    }

    /// An Objective-C error (`AVError`), a struct over an NSError on iOS: the first of its codes, or nil.
    private func errorCode(_ id: String, _ node: DeclSyntax) -> String? {
        guard inheritance(of: node).first?.inheritedTypes.contains(where: { $0.type.trimmedDescription == "CustomNSError" }) == true, keptTypes.contains("\(id).Code"), !dropped.contains("\(id).Code") else { return nil }
        return index.types["\(id).Code"]?.node.as(EnumDeclSyntax.self)?.memberBlock.members.lazy.compactMap { $0.decl.as(EnumCaseDeclSyntax.self)?.elements.first?.name.text }.first
    }

    private func isCategory(_ ext: StubDecl) -> Bool {
        index.objectiveC.contains(ext.node.root.id) && ext.node.as(ExtensionDeclSyntax.self)?.genericWhereClause == nil
    }
    private static let textProtocols: Set = ["UITextInput", "UIKeyInput"]
    private static let objectRoots: Set = ["UIResponder", "UIBarItem", "UIImage"]
    private func isCategoryMember(_ m: StubDecl) -> Bool { m.node.is(FunctionDeclSyntax.self) || m.node.is(VariableDeclSyntax.self) }

    private func writeType(_ id: String, depth: Int) {
        guard let entry = index.types[id], keptTypes.contains(id) else { return }
        let node = entry.node
        let start = lines.count + 1
        let keyword: String
        var generics = "", whereClause = ""
        if let c = node.as(ClassDeclSyntax.self) { keyword = "class"; generics = c.genericParameterClause?.trimmedDescription ?? ""; whereClause = c.genericWhereClause.map { " " + $0.trimmedDescription } ?? "" }
        else if let s = node.as(StructDeclSyntax.self) { keyword = "struct"; generics = s.genericParameterClause?.trimmedDescription ?? ""; whereClause = s.genericWhereClause.map { " " + $0.trimmedDescription } ?? "" }
        else if let e = node.as(EnumDeclSyntax.self) { keyword = "enum"; generics = e.genericParameterClause?.trimmedDescription ?? ""; whereClause = e.genericWhereClause.map { " " + $0.trimmedDescription } ?? "" }
        else if node.is(ProtocolDeclSyntax.self) { keyword = "protocol" }
        else if let a = node.as(ActorDeclSyntax.self) { keyword = "actor"; generics = a.genericParameterClause?.trimmedDescription ?? "" }
        else { return }
        let attrs = attributes(node.as(ClassDeclSyntax.self)?.attributes ?? node.as(StructDeclSyntax.self)?.attributes ?? node.as(EnumDeclSyntax.self)?.attributes ?? node.as(ProtocolDeclSyntax.self)?.attributes ?? node.as(ActorDeclSyntax.self)?.attributes)
        let name = String(id.split(separator: ".").last!)
        emit("\(attrs)\(modifierText(modifiers(node)))\(keyword) \(name)\(generics)\(inheritanceText(node, scope: entry.owner, typeID: id))\(whereClause) {", depth)
        let isProtocol = keyword == "protocol"
        if keyword == "class" {
            let sup = superclassText(id)
            if isRootClass(id) { emit("public let _stubValues = StubValues()", depth + 1) }
            if ownInit(id) {
                // Its interface declares init() otherwise (failable, throwing): the stub's own is init(_stub:).
                let overrides = superclass(of: id).map(ownInit) ?? false
                emit("public \(overrides ? "override " : "")init(_stub: Void) { \(sup != nil ? superInit(id) : "") }", depth + 1)
            } else if !inheritsInits(id) {
                let overrides = sup != nil && !(superclass(of: id).map(ownInit) ?? false)
                emit("public \(overrides ? "override " : "")init() \(sup != nil ? "{ \(superInit(id)) }" : "{}")", depth + 1)
            }
            emit("nonisolated \(superclass(of: id) != nil ? (hasModifier(node, "open") ? "open override class" : "public override class") : (hasModifier(node, "open") ? "open class" : "public class")) func _stubMake() -> Any { Stub.made { \(name)(\(ownInit(id) ? "_stub: ()" : "")) } }", depth + 1)
        }
        var skip: Set<String> = []
        if keyword == "struct", let raw = rawType(id) {
            // A raw-value struct (an option set, a string-typed constant): its value is its raw value.
            emit("public let rawValue: \(raw)", depth + 1)
            emit("public init(rawValue: \(raw)) { self.rawValue = rawValue }", depth + 1)
            skip = ["\(id).rawValue", "\(id).init(rawValue:)"]
        } else if keyword == "struct", let first = errorCode(id, node) {
            // An error is its code; what else an NSError carries (`userInfo`) is not kept.
            emit("public let code: Code", depth + 1)
            emit("public init(_ code: Code, userInfo: [String: Any] = [:]) { self.code = code }", depth + 1)
            emit("public init() { code = .\(first) }", depth + 1)
            skip = ["\(id).code", "\(id).init(_:userInfo:)", "\(id).init()"]
        } else if keyword == "struct" {
            // A C struct: all its fields, and its empty value (`init()`).
            for m in entry.members where isStoredField(m) { keep(m.id) }
            if !entry.members.contains(where: { $0.id == "\(id).init()" && kept.contains($0.id) }), !entry.members.contains(where: isGiven) { emit("public init() {}", depth + 1) }
        }
        for m in entry.members where kept.contains(m.id) && !skip.contains(m.id) {
            // `init()` is the stub's own, above, for classes (unless the interface's is failable or throws).
            if keyword == "class", m.id == "\(id).init()", !ownInit(id) { continue }
            // The overlay and the synthesized interface may both print a declaration: once.
            guard written.insert(signatureKey(m)).inserted else { continue }
            write(member: m, depth: depth + 1, inProtocol: isProtocol, inExtension: false)
        }
        // An Objective-C category's methods and properties (UIView's layoutSubviews, tintColor) are
        // overridable there, and not in a Swift extension: they are written in the class.
        if keyword == "class" {
            for ext in index.extensions where ext.extended == id && isCategory(ext) {
                for m in ext.members where isCategoryMember(m) && kept.contains(m.id) && !(dropped.contains("again: \(m.id)") && writtenIDs.contains(m.id)) && written.insert(signatureKey(m)).inserted {
                    write(member: m, depth: depth + 1, inProtocol: false, inExtension: false)
                }
            }
        }
        // What a category puts on every NSObject (UIKit's accessibility) is overridable too: written in the
        // classes at the root of what UIKit shows, and nowhere else.
        if keyword == "class", Self.objectRoots.contains(id) {
            for ext in index.extensions where ext.extended == "NSObject" {
                for m in ext.members where isCategoryMember(m) && hasModifier(m.node, "open") && kept.contains(m.id) && written.insert("\(id)|" + signatureKey(m)).inserted {
                    write(member: m, depth: depth + 1, inProtocol: false, inExtension: false)
                }
            }
        }
        // UITextField and UITextView do what UITextInput asks in methods of their own, which their interface does
        // not print and a subclass overrides (caretRect(for:), deleteBackward()).
        if keyword == "class", index.objectiveC.contains(node.root.id), let clause = inheritance(of: node).first {
            var asked = clause.inheritedTypes.map { simpleName($0.type.trimmedDescription) }.filter { Self.textProtocols.contains($0) }, seen = Set<String>()
            openRequirement = true
            while let p = asked.popLast() {
                guard seen.insert(p).inserted, let protocolNode = index.types[p]?.node else { continue }
                asked += inheritance(of: protocolNode).first?.inheritedTypes.map { simpleName($0.type.trimmedDescription) }.filter { Self.textProtocols.contains($0) } ?? []
                for m in members(of: p) where m.node.is(FunctionDeclSyntax.self) && kept.contains(m.id) {
                    let suffix = String(m.id.dropFirst(p.count))
                    var s: String? = id, has = false
                    while let cur = s, !has { has = members(of: cur).contains { $0.id == cur + suffix && kept.contains($0.id) }; s = superclass(of: cur) }
                    if !has { write(member: m, depth: depth + 1, inProtocol: false, inExtension: false) }
                }
            }
            openRequirement = false
        }
        // init?(coder:) is required (NSCoding's, on iOS): every class below one that declares it has it.
        if keyword == "class", !inheritsInits(id), !entry.members.contains(where: { $0.id == "\(id).init(coder:)" && kept.contains($0.id) }), let coding = codingAncestor(of: id) {
            emit("public required init\(coding.optionalMark?.text ?? "")(coder: NSCoder) { \(superInit(id)) }", depth + 1)
        }
        if keyword == "class", !inheritsInits(id) { writeInheritedInits(id, depth: depth + 1) }
        for nested in index.typeOrder where index.types[nested]?.owner == id { writeType(nested, depth: depth + 1) }
        emit("}", depth)
        if keyword == "class", isRootClass(id) { fileScope.append("extension \(id): _StubMakeable {}") }
        // `catch CKError.networkFailure`: an error is caught by its code, as an imported one is.
        if keyword == "struct", errorCode(id, node) != nil { fileScope.append("extension \(id).Code { public static func ~= (code: \(id).Code, error: any Swift.Error) -> Bool { (error as? \(id))?.code == code } }") }
        if keyword == "struct", rawType(id) == nil, !isGeneric(id), !dropped.contains("\(id): StubDefault") { fileScope.append("extension \(id): StubDefault { public static var stubDefault: \(id) { \(id)() } }") }
        // An enum's first case that carries nothing, for what is asked of an app's stand-in and nobody answers (an enum of numbers
        // has its zero).
        if let e = node.as(EnumDeclSyntax.self), !isGeneric(id), !["Int", "UInt", "Int8", "UInt8", "Int16", "UInt16", "Int32", "UInt32", "Int64", "UInt64", "Double", "Float"].contains(e.inheritanceClause?.inheritedTypes.first.map { simpleName($0.type.trimmedDescription) } ?? ""),
           let first = e.memberBlock.members.lazy.compactMap({ $0.decl.as(EnumCaseDeclSyntax.self) }).flatMap(\.elements).first(where: { $0.parameterClause == nil && kept.contains("\(id).\($0.name.text)") })?.name.text {
            fileScope.append("extension \(id): StubFirstCase { public static var stubDefault: \(id) { .\(first) } }")
        }
        if depth == 0 { for line in fileScope { emit(line, 0) }; fileScope = [] }
        record(id, from: start)
        // A protocol's optional requirements: required here, with a default that does nothing. An
        // Objective-C protocol's every requirement: the SDK's classes conform through the runtime
        // (UIView's +appearance), which the synthesized interface does not print on the class; a class's
        // own member still wins over the default.
        if isProtocol {
            let fromHeaders = index.objectiveC.contains(entry.node.root.id)
            let optional = entry.members.filter { kept.contains($0.id) && (fromHeaders || hasModifier($0.node, "optional")) }
            if !optional.isEmpty {
                let s = lines.count + 1
                emit("extension \(id) {", depth)
                for m in optional { write(member: m, depth: depth + 1, inProtocol: true, inExtension: true, defaultImplementation: true) }
                emit("}", depth)
                record(id, from: s)
            }
        }
    }

    func write() -> String {
        emit("// Generated by oracle/coverage `swiftui-coverage stubs` from the pinned SDK's \(framework) interface", 0)
        emit("// (oracle/stubs/generate.mjs). Declarations an app reaches; bodies are motu's (MIT): no behaviour of Apple's.", 0)
        emit("// Do not edit: knobs, witnesses and drawing go beside it (docs/proposals/ios-apple-stubs.md).", 0)
        emit("import AppleStubs", 0)
        emit("import AppleAdditions", 0)
        // Its Core Foundation names, before the engine's CoreGraphics brings Linux's own.
        for name in ["CFTypeRef", "CFString", "CFDictionary", "CFMutableDictionary", "CFArray", "CFMutableArray", "CFData", "CFMutableData", "CFURL", "CFNumber", "CFBoolean", "CFError", "CFPropertyList", "CFUUID"] { emit("import typealias AppleAdditions.\(name)", 0) }
        emit("import Foundation", 0)
        // URLRequest and URLResponse are Foundation's own on iOS.
        emit("#if canImport(FoundationNetworking)", 0)
        emit("import FoundationNetworking", 0)
        emit("#endif", 0)
        for module in imports { emit("import \(module)", 0) }
        for module in exports { emit("@_exported import \(module)", 0) }
        emit("", 0)
        for id in index.typeOrder where index.types[id]?.owner == nil && !index.external.contains(id) { writeType(id, depth: 0) }
        // Types the framework nests in another's (UIKit's NSAttributedString.DocumentType).
        for id in index.typeOrder where keptTypes.contains(id) && !dropped.contains(id) {
            guard let owner = index.types[id]?.owner, index.types[owner] == nil || index.external.contains(owner), !index.external.contains(id), !dropped.contains("extension \(owner)") else { continue }
            let start = lines.count + 1
            emit("extension \(owner) {", 0)
            writeType(id, depth: 1)
            emit("}", 0)
            record("extension \(owner)", from: start)
            for line in fileScope { emit(line, 0) }
            fileScope = []
        }
        for ext in index.extensions {
            let constraint = ext.node.as(ExtensionDeclSyntax.self)?.genericWhereClause?.trimmedDescription ?? ""
            let onRoots = ext.extended == "NSObject" && !Self.objectRoots.isDisjoint(with: keptTypes)
            let members = ext.members.filter { kept.contains($0.id) && !(onRoots && isCategoryMember($0) && hasModifier($0.node, "open")) && !(dropped.contains("again: \($0.id)") && writtenIDs.contains($0.id)) && written.insert((constraint.isEmpty ? "" : constraint + "|") + signatureKey($0)).inserted }
            guard !members.isEmpty else { continue }
            if let extended = ext.extended {
                if index.types[extended] != nil && !keptTypes.contains(extended) { continue }
                if dropped.contains(extended) || dropped.contains("extension \(extended)") { continue }
                let node = ext.node.as(ExtensionDeclSyntax.self)!
                let start = lines.count + 1
                emit("\(attributes(node.attributes))extension \(node.extendedType.trimmedDescription.replacingOccurrences(of: "\(framework).", with: ""))\(node.genericWhereClause.map { " " + $0.trimmedDescription } ?? "") {", 0)
                let isProtocol = index.types[extended]?.node.kind == .protocolDecl
                for m in members { write(member: m, depth: 1, inProtocol: false, inExtension: true, defaultImplementation: isProtocol) }
                emit("}", 0)
                record("extension \(extended)", from: start)
            } else {
                for m in members { write(member: m, depth: 0, inProtocol: false, inExtension: false) }
            }
        }
        // Swift's names for what Linux's Foundation declares itself.
        return lines.joined(separator: "\n").replacingOccurrences(of: "CoreFoundation.CG", with: "CG").replacingOccurrences(of: "ObjectiveC.NSObject", with: "NSObject").replacingOccurrences(of: "ObjectiveC.Selector", with: "Selector")
            // SwiftUI is one module here; a property's opaque type has no alias.
            .replacingOccurrences(of: "SwiftUICore.", with: "SwiftUI.")
            // Foundation's on iOS, AppleAdditions' here.
            .replacingOccurrences(of: "Foundation.NSItemProvider", with: "NSItemProvider").replacingOccurrences(of: "Foundation.NSUserActivity", with: "NSUserActivity").replacingOccurrences(of: "Foundation.UndoManager", with: "UndoManager").replacingOccurrences(of: "Foundation.LocalizedStringResource", with: "LocalizedStringResource") + "\n"
    }
}

enum AnyCodable: Encodable {
    case string(String), int(Int)
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self { case let .string(s): try c.encode(s); case let .int(i): try c.encode(i) }
    }
}

func runStubs(_ args: inout [String]) throws {
    guard let framework = moduleNames.first, moduleNames.count == 1 else {
        FileHandle.standardError.write("stubs: --framework <Name> is required\n".data(using: .utf8)!); exit(2)
    }
    let usedPath = option(&args, "--used").first ?? ""
    let used = try JSONDecoder().decode([String: Int].self, from: Data(contentsOf: URL(fileURLWithPath: usedPath)))
    let dropped = try option(&args, "--drop").first.map { try JSONDecoder().decode([String].self, from: Data(contentsOf: URL(fileURLWithPath: $0))) } ?? []
    let mapPath = option(&args, "--map").first
    let wholeUnder = Int(option(&args, "--whole-under").first ?? "") ?? 0
    let importModules = option(&args, "--import")
    let exportModules = option(&args, "--export")
    let external = option(&args, "--external")
    let index = StubIndex()
    for path in args {
        guard let tree = parseInterface(path) else { FileHandle.standardError.write("cannot read \(path)\n".data(using: .utf8)!); exit(2) }
        index.add(file: tree, objectiveC: path.hasSuffix(".synthesized.swift"))
    }
    // `--whole`: every public symbol, not only those used (a small framework, whose use the mined
    // apps cannot speak for).
    var keep = Set(used.filter { $0.value > 0 }.keys)
    let whole = index.types.count <= wholeUnder
    for path in external { if let tree = parseInterface(path) { index.addExternal(file: tree) } }
    if whole {
        for (id, t) in index.types where !index.external.contains(id) { keep.insert(id); for m in t.members { keep.insert(m.id) } }
        for e in index.extensions { for m in e.members { keep.insert(m.id) } }
        keep = keep.filter { !$0.split(separator: ".").contains { $0.hasPrefix("_") } }
    }
    let writer = StubWriter(index: index, framework: framework, used: keep, dropped: Set(dropped))
    writer.imports = importModules
    writer.exports = exportModules
    FileHandle.standardOutput.write(writer.write().data(using: .utf8)!)
    if let mapPath {
        let encoder = JSONEncoder(); encoder.outputFormatting = [.sortedKeys]
        try encoder.encode(writer.map).write(to: URL(fileURLWithPath: mapPath))
    }
    FileHandle.standardError.write("\(framework)\(whole ? " (whole)" : ""): \(writer.keptTypes.subtracting(index.external).count) types, \(writer.map.count) declarations written of \(index.types.count - index.external.count) types\n".data(using: .utf8)!)
}
