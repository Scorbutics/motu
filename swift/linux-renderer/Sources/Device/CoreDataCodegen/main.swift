// motu-coredata-codegen <model.xcdatamodeld> <out.swift> [<out.momd> [<module>]]: the Swift Xcode generates for a Core Data
// model's entities whose codegen is "Class Definition" (the class and its properties) or
// "Category/Extension" (the properties; the app writes the class). Xcode declares the properties
// @NSManaged; on Linux they are computed, reading and writing the object's values by key, so nothing
// is left to the Objective-C runtime. The types are Xcode's: object types optional, scalars when the
// model says so, to-many relationships NSSet (NSOrderedSet when ordered), with add/remove accessors.
// With a third path, the model itself as its compiled name: a resource <Name>.momd. With the target's
// module too, the model's unqualified class names are qualified with it: on iOS such a name is the
// Objective-C name a class declares (`@objc(Trip)`), which Linux has no runtime for (objc-free.mjs).
import Foundation
#if canImport(FoundationXML)
import FoundationXML
#endif

let arguments = CommandLine.arguments
guard (3...5).contains(arguments.count) else {
    FileHandle.standardError.write("usage: motu-coredata-codegen <model.xcdatamodeld> <out.swift> [<out.momd> [<module>]]\n".data(using: .utf8)!)
    exit(2)
}
let model = URL(fileURLWithPath: arguments[1])
let output = URL(fileURLWithPath: arguments[2])

struct Attribute { var name: String, type: String, scalar: Bool, custom: String? }
struct Relationship { var name: String, destination: String, toMany: Bool, ordered: Bool }
struct Entity {
    var name: String, className: String, codegen: String, parent: String?
    var attributes: [Attribute] = [], relationships: [Relationship] = []
}

final class Reader: NSObject, XMLParserDelegate {
    var entities: [Entity] = []
    func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes a: [String: String] = [:]) {
        switch name {
        case "entity":
            let entityName = a["name"] ?? ""
            entities.append(Entity(name: entityName, className: a["representedClassName"] ?? entityName,
                                   codegen: a["codeGenerationType"] ?? "", parent: a["parentEntity"]))
        case "attribute" where !entities.isEmpty:
            entities[entities.count - 1].attributes.append(Attribute(name: a["name"] ?? "", type: a["attributeType"] ?? "",
                                                                     scalar: a["usesScalarValueType"] == "YES", custom: a["customClassName"]))
        case "relationship" where !entities.isEmpty:
            entities[entities.count - 1].relationships.append(Relationship(name: a["name"] ?? "", destination: a["destinationEntity"] ?? "",
                                                                           toMany: a["toMany"] == "YES", ordered: a["ordered"] == "YES"))
        default:
            break
        }
    }
}

func contents(of model: URL) -> URL {
    guard model.pathExtension == "xcdatamodeld" else { return model.appendingPathComponent("contents") }
    let plist = (try? PropertyListSerialization.propertyList(from: Data(contentsOf: model.appendingPathComponent(".xccurrentversion")), format: nil)) as? [String: Any]
    let version = plist?["_XCCurrentVersionName"] as? String
        ?? (try? FileManager.default.contentsOfDirectory(atPath: model.path))?.filter { $0.hasSuffix(".xcdatamodel") }.sorted().last
        ?? ""
    return model.appendingPathComponent(version).appendingPathComponent("contents")
}

let reader = Reader()
guard let data = try? Data(contentsOf: contents(of: model)) else {
    FileHandle.standardError.write("motu-coredata-codegen: no model contents in \(model.path)\n".data(using: .utf8)!)
    exit(1)
}
let parser = XMLParser(data: data)
parser.delegate = reader
guard parser.parse() else { exit(1) }

let classOf = Dictionary(reader.entities.map { ($0.name, $0.className) }, uniquingKeysWith: { a, _ in a })

/// The Swift type of an attribute and how it is read, as Xcode declares it.
func declaration(_ a: Attribute) -> (type: String, getter: String) {
    let key = "\"\(a.name)\""
    switch a.type {
    case "Integer 16": return a.scalar ? ("Int16", "_scalar(\(key))") : ("NSNumber?", "_value(\(key))")
    case "Integer 32": return a.scalar ? ("Int32", "_scalar(\(key))") : ("NSNumber?", "_value(\(key))")
    case "Integer 64": return a.scalar ? ("Int64", "_scalar(\(key))") : ("NSNumber?", "_value(\(key))")
    case "Double": return a.scalar ? ("Double", "_floating(\(key))") : ("NSNumber?", "_value(\(key))")
    case "Float": return a.scalar ? ("Float", "_floating(\(key))") : ("NSNumber?", "_value(\(key))")
    case "Boolean": return a.scalar ? ("Bool", "_bool(\(key))") : ("NSNumber?", "_value(\(key))")
    case "String": return ("String?", "_value(\(key))")
    case "Date": return ("Date?", "_value(\(key))")
    case "UUID": return ("UUID?", "_value(\(key))")
    case "Binary": return ("Data?", "_value(\(key))")
    case "URI": return ("URL?", "_value(\(key))")
    case "Decimal": return ("NSDecimalNumber?", "_value(\(key))")
    default: return ("\(a.custom ?? "NSObject")?", "_value(\(key))")
    }
}

func capitalized(_ s: String) -> String { s.prefix(1).uppercased() + s.dropFirst() }

var out = """
// GENERATED by motu-coredata-codegen from \(model.lastPathComponent): the classes Xcode generates for
// its entities, their properties computed over the object's values (no @NSManaged on Linux).
import CoreData
import Foundation

"""
for entity in reader.entities where entity.codegen == "class" || entity.codegen == "category" {
    let type = entity.className.split(separator: ".").last.map(String.init) ?? entity.className
    if entity.codegen == "class" {
        let superclass = entity.parent.flatMap { classOf[$0] } ?? "NSManagedObject"
        out += "\npublic class \(type): \(superclass) {}\n"
    }
    out += "\nextension \(type) {\n"
    out += "    public class func fetchRequest() -> NSFetchRequest<\(type)> { NSFetchRequest<\(type)>(entityName: \"\(entity.name)\") }\n"
    for attribute in entity.attributes {
        let (swiftType, getter) = declaration(attribute)
        out += "    public var \(attribute.name): \(swiftType) { get { \(getter) } set { setValue(newValue, forKey: \"\(attribute.name)\") } }\n"
    }
    for relationship in entity.relationships {
        let destination = classOf[relationship.destination] ?? "NSManagedObject"
        let swiftType = relationship.toMany ? (relationship.ordered ? "NSOrderedSet?" : "NSSet?") : "\(destination)?"
        out += "    public var \(relationship.name): \(swiftType) { get { _value(\"\(relationship.name)\") } set { setValue(newValue, forKey: \"\(relationship.name)\") } }\n"
        if relationship.toMany {
            let n = capitalized(relationship.name)
            out += "    public func addTo\(n)(_ value: \(destination)) { _add(value, to: \"\(relationship.name)\") }\n"
            out += "    public func removeFrom\(n)(_ value: \(destination)) { _remove(value, from: \"\(relationship.name)\") }\n"
            out += "    public func addTo\(n)(_ values: NSSet) { _add(values, to: \"\(relationship.name)\") }\n"
            out += "    public func removeFrom\(n)(_ values: NSSet) { _remove(values, from: \"\(relationship.name)\") }\n"
        }
    }
    out += "}\n"
    if entity.codegen == "class" { out += "\nextension \(type): Identifiable {}\n" }
}
try out.write(to: output, atomically: true, encoding: .utf8)
// The compiled model's place, as Xcode's momc writes it (<Name>.momd among the target's resources): here
// the current version's contents, which CoreData's NSManagedObjectModel(contentsOf:) reads.
if arguments.count >= 4 {
    var compiled = data
    if arguments.count == 5, var text = String(data: data, encoding: .utf8) {
        let module = arguments[4]
        let pattern = try NSRegularExpression(pattern: #"representedClassName="([^".]+)""#)
        text = pattern.stringByReplacingMatches(in: text, range: NSRange(text.startIndex..., in: text),
                                                withTemplate: "representedClassName=\"\(module).$1\"")
        compiled = Data(text.utf8)
    }
    try compiled.write(to: URL(fileURLWithPath: arguments[3]))
}
