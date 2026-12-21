import SwiftParser
import SwiftSyntax

// The REGISTRY: code that mounts each declared view by name. Swift has no way to look a SwiftUI view up
// by name at runtime, so the lagoon host is compiled with a table built from the app's own sources:
// for each island `target` ("SettleKit.BalanceList"), the view's initializer as the app declares it,
// each value parameter decoded from the seed by its declared type (its default, when the app gives one,
// is the app's own expression, copied), and each closure parameter turned into an `event` named after it.
//
// The app is read, never changed: the generated file lives in motu's folder and imports the app's
// module with `@testable import`, so internal views and types need no `public`.

/// One parameter of the initializer the registry calls.
public struct Parameter: Equatable {
    /// The argument label the call uses; nil for an unlabelled (`_`) parameter.
    public var label: String?
    /// The name the seed and the contract use: the label, or the parameter's own name when unlabelled.
    public var name: String
    public var type: String
    /// The app's default expression, as written.
    public var defaultValue: String?
    /// For a closure: how many arguments it takes. nil for a value.
    public var closureArity: Int?
    /// A closure returning something other than Void: the renderer cannot answer for the app.
    public var closureReturns: String?
    /// A root's place: a closure returning a view the caller chooses.
    public var place: Bool = false
}

/// A view the registry can mount.
public struct ViewDecl: Equatable {
    public var module: String
    public var name: String
    public var parameters: [Parameter]
    /// The imports of the file that declares it: its parameter types and defaults are written in them.
    public var imports: [String]
    /// Generic over the views it is given: it can only be a region's root.
    public var generic: Bool = false
    /// An `App`: the island is the whole app, as its first window shows it (`init()`, as the system
    /// starts it).
    public var app: Bool = false
    public var target: String { "\(module).\(name)" }
    public var places: [Parameter] { parameters.filter(\.place) }
}

public struct RegistryError: Error, CustomStringConvertible {
    public let description: String
    public init(_ d: String) { description = d }
}

/// Every non-generic struct conforming to `View` in `source`, with the initializer a caller uses; and
/// every `App`, which the system starts with `init()`.
public func views(in source: String, module: String) -> [String: Result<ViewDecl, RegistryError>] {
    let file = Parser.parse(source: source)
    let imports = file.statements.compactMap { $0.item.as(ImportDeclSyntax.self) }
        .map { $0.trimmedDescription }
        .filter { !$0.contains("SwiftUI") }
    var out: [String: Result<ViewDecl, RegistryError>] = [:]
    for decl in structs(file) {
        let name = decl.name.text
        let inherited = decl.inheritanceClause?.inheritedTypes.map(\.type.trimmedDescription) ?? []
        if inherited.contains("App") {
            out[name] = .success(ViewDecl(module: module, name: name, parameters: [], imports: imports, app: true))
            continue
        }
        guard inherited.contains("View") else { continue }
        let generics = decl.genericParameterClause?.parameters.map(\.name.text) ?? []
        out[name] = parameters(of: decl).map { params in
            var params = params
            // A closure returning one of the view's own generic parameters is a PLACE: what the caller
            // puts there (`@ViewBuilder picker: () -> Picker`).
            for i in params.indices where params[i].closureArity != nil {
                if let r = params[i].closureReturns, generics.contains(r) { params[i].place = true; params[i].closureReturns = nil }
            }
            return ViewDecl(module: module, name: name, parameters: params, imports: imports, generic: !generics.isEmpty)
        }
    }
    return out
}

private func structs(_ file: SourceFileSyntax) -> [StructDeclSyntax] {
    final class Finder: SyntaxVisitor {
        var found: [StructDeclSyntax] = []
        override func visit(_ node: StructDeclSyntax) -> SyntaxVisitorContinueKind {
            found.append(node)
            return .skipChildren // a view nested in a view is not one the app places by name
        }
    }
    let f = Finder(viewMode: .sourceAccurate)
    f.walk(file)
    return f.found
}

/// The explicit initializer, when the view declares one (the first that is not failable); else the
/// memberwise one Swift synthesizes from its stored properties.
private func parameters(of decl: StructDeclSyntax) -> Result<[Parameter], RegistryError> {
    let members = decl.memberBlock.members.map(\.decl)
    let inits = members.compactMap { $0.as(InitializerDeclSyntax.self) }.filter { $0.optionalMark == nil }
    if let first = inits.first {
        return collect(first.signature.parameterClause.parameters.map { p in
            let label = p.firstName.text == "_" ? nil : p.firstName.text
            return (label, label ?? (p.secondName?.text ?? p.firstName.text), p.type, p.defaultValue?.value.trimmedDescription)
        }, view: decl.name.text)
    }
    var stored: [(String?, String, TypeSyntax, String?)] = []
    for v in members.compactMap({ $0.as(VariableDeclSyntax.self) }) {
        if v.modifiers.contains(where: { $0.name.text == "static" || $0.name.text == "lazy" }) { continue }
        // A property wrapper (@State, @Environment, @Binding…) is the view's own state, or the
        // environment's: not an input. (A @Binding input is a later milestone.)
        let wrappers = v.attributes.compactMap { $0.as(AttributeSyntax.self)?.attributeName.trimmedDescription }.filter { $0 != "ViewBuilder" }
        if !wrappers.isEmpty || v.attributes.contains(where: { $0.is(IfConfigDeclSyntax.self) }) { continue }
        let isLet = v.bindingSpecifier.text == "let"
        for b in v.bindings {
            guard b.accessorBlock == nil, let id = b.pattern.as(IdentifierPatternSyntax.self)?.identifier.text else { continue }
            let initial = b.initializer?.value.trimmedDescription
            if isLet && initial != nil { continue } // a constant: not in the memberwise initializer
            guard let type = b.typeAnnotation?.type else {
                return .failure(RegistryError("\(decl.name.text).\(id) has no written type: the memberwise initializer's parameter type cannot be read"))
            }
            stored.append((id, id, type, initial))
        }
    }
    return collect(stored, view: decl.name.text)
}

private func collect(_ raw: [(String?, String, TypeSyntax, String?)], view: String) -> Result<[Parameter], RegistryError> {
    .success(raw.map { label, name, type, def in
        var p = Parameter(label: label, name: name, type: type.trimmedDescription, defaultValue: def)
        if let fn = functionType(type) {
            p.closureArity = fn.parameters.count
            let ret = fn.returnClause.type.trimmedDescription
            if ret != "Void" && ret != "()" { p.closureReturns = ret }
        }
        return p
    })
}

/// The function type under `@escaping`, `@Sendable`, parentheses and an Optional.
private func functionType(_ type: TypeSyntax) -> FunctionTypeSyntax? {
    if let f = type.as(FunctionTypeSyntax.self) { return f }
    if let a = type.as(AttributedTypeSyntax.self) { return functionType(a.baseType) }
    if let o = type.as(OptionalTypeSyntax.self) { return functionType(o.wrappedType) }
    if let o = type.as(ImplicitlyUnwrappedOptionalTypeSyntax.self) { return functionType(o.wrappedType) }
    if let t = type.as(TupleTypeSyntax.self), t.elements.count == 1, let only = t.elements.first {
        return functionType(only.type)
    }
    return nil
}

/// The Swift file that mounts `targets`, read from `sources` (module name → the contents of its files).
public func generate(targets: [String], roots: [String] = [], sources: [String: [String]]) throws -> String {
    var found: [String: Result<ViewDecl, RegistryError>] = [:]
    for (module, files) in sources {
        for file in files {
            for (name, decl) in views(in: file, module: module) { found["\(module).\(name)"] = decl }
        }
    }
    var decls: [ViewDecl] = []
    var rootDecls: [ViewDecl] = []
    var problems: [String] = []
    func lookup(_ target: String) -> ViewDecl? {
        switch found[target] {
        case .success(let d)?: return d
        case .failure(let e)?: problems.append(e.description)
        case nil:
            let module = target.split(separator: ".").first.map(String.init) ?? ""
            problems.append(sources[module] == nil
                ? "\(target): no sources were given for the module '\(module)' (--module \(module)=<dir>)"
                : "\(target): no struct conforming to View named '\(target.split(separator: ".").dropFirst().joined(separator: "."))' in \(module)'s sources")
        }
        return nil
    }
    for target in Set(targets).sorted() {
        guard let d = lookup(target) else { continue }
        if d.generic {
            problems.append("\(target) is generic: an island is a view of values and closures; a view of other views is a region's root (nativeRoot)")
            continue
        }
        for p in d.parameters where p.closureReturns != nil {
            problems.append("\(target): '\(p.name)' returns \(p.closureReturns!): an island's output returns nothing (the host acts on it)")
        }
        decls.append(d)
    }
    for target in Set(roots).sorted() {
        guard let d = lookup(target) else { continue }
        if d.places.isEmpty {
            problems.append("\(target) has no places: a root takes the views it arranges as closures (`@ViewBuilder picker: () -> Picker`)")
        }
        for p in d.parameters where !p.place && p.defaultValue == nil {
            problems.append("\(target): '\(p.name)' has no default: a root is drawn from the app's own defaults, with islands in its places")
        }
        rootDecls.append(d)
    }
    if !problems.isEmpty { throw RegistryError(problems.joined(separator: "\n")) }

    // A module whose islands take nothing (an App, a view with no parameters) and arrange nothing (no
    // root) is imported by those declarations alone (`@testable import struct M.T`): nothing else of it is
    // in scope, so two apps that each declare a `ContentView` do not collide in this file, whatever their
    // modules are named (`M.ContentView` cannot say it when M also declares a type named M). A module whose
    // islands take values is imported whole: their parameter types and defaults are written in its names.
    var imports = Set(["import MotuRenderer", "import SwiftUI"])
    let whole = Set(decls.filter { !$0.parameters.isEmpty }.map(\.module) + rootDecls.map(\.module))
    for d in decls + rootDecls {
        imports.insert(whole.contains(d.module) ? "@testable import \(d.module)" : "@testable import struct \(d.module).\(d.name)")
        for i in d.imports where !i.hasSuffix(" \(d.module)") { imports.insert(i) }
    }
    var out = """
    // GENERATED by motu-ios-registry from the app's own sources: do not edit by hand.
    //
    // Each island the lagoon declares (its `target`), mounted by name: values decoded from the seed by the
    // type the view declares (the app's own default when the seed leaves one out), closures reported as
    // events named after their parameter.

    """
    out += imports.sorted { a, b in rank(a) == rank(b) ? a < b : rank(a) < rank(b) }.joined(separator: "\n") + "\n\n"
    // An empty dictionary is `[:]` in Swift: a project with no island (or no region) yet still builds.
    out += "let motuRegistry: [String: MotuIsland] = [" + (decls.isEmpty ? ":" : "\n")
    for d in decls {
        let inputs = d.parameters.filter { $0.closureArity == nil }.map { "\"\($0.name)\"" }.joined(separator: ", ")
        let outputs = d.parameters.filter { $0.closureArity != nil }.map { "\"\($0.name)\"" }.joined(separator: ", ")
        if d.app {
            out += "    \"\(d.target)\": MotuIsland(app: { \(d.name)() }),\n"
            continue
        }
        out += "    \"\(d.target)\": MotuIsland(inputs: [\(inputs)], outputs: [\(outputs)]) { seed, emit in\n"
        if d.parameters.isEmpty {
            out += "        AnyView(\(d.name)())\n"
        } else {
            out += "        AnyView(\(d.name)(\n"
            out += d.parameters.map { "            " + argument($0) }.joined(separator: ",\n") + "\n"
            out += "        ))\n"
        }
        out += "    },\n"
    }
    out += "]\n"
    // Roots: each place filled with what the renderer placed there (an island, or nothing yet). A value
    // parameter keeps the app's own default: the root ARRANGES, the islands are what it shows.
    out += "\nlet motuRoots: [String: MotuRoot] = [" + (rootDecls.isEmpty ? ":" : "\n")
    for d in rootDecls {
        let places = d.places.map { "\"\($0.name)\"" }.joined(separator: ", ")
        out += "    \"\(d.target)\": MotuRoot(places: [\(places)]) { place in\n"
        let args = d.places.map { p in (p.label.map { "\($0): " } ?? "") + "{ place(\"\(p.name)\") }" }
        out += "        AnyView(\(d.name)(\(args.joined(separator: ", "))))\n"
        out += "    },\n"
    }
    out += "]\n"
    return out
}

private func rank(_ line: String) -> Int {
    line.hasPrefix("@testable") ? 1 : 0
}

private func argument(_ p: Parameter) -> String {
    let label = p.label.map { "\($0): " } ?? ""
    if let arity = p.closureArity {
        let args = (0..<arity).map { "a\($0)" }
        let call = "emit(\"\(p.name)\", [\(args.joined(separator: ", "))])"
        return label + (arity == 0 ? "{ \(call) }" : "{ \(args.joined(separator: ", ")) in \(call) }")
    }
    let t = p.type
    if let def = p.defaultValue {
        return "\(label)try seed.value(\"\(p.name)\", or: \(def) as \(t))"
    }
    return "\(label)try seed.value(\"\(p.name)\") as \(t)"
}
