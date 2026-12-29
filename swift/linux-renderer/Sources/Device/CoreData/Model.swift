// The managed object model: the app's own .xcdatamodeld, read as Xcode's model editor writes it (each
// version's `contents`, an XML document; `.xccurrentversion` names the current one). iOS ships it compiled
// (a .momd); on Linux the source is among the app's resources, as SwiftPM copies them.
import Foundation
#if canImport(FoundationXML)
import FoundationXML
#endif

open class NSManagedObjectModel: NSObject {
    nonisolated(unsafe) static var loaded: [NSManagedObjectModel] = []
    public var entities: [NSEntityDescription] {
        didSet { link() }
    }
    public var entitiesByName: [String: NSEntityDescription] {
        Dictionary(entities.compactMap { e in e.name.map { ($0, e) } }, uniquingKeysWith: { a, _ in a })
    }
    public var versionIdentifiers: Set<AnyHashable> = []

    public override init() {
        entities = []
        super.init()
        Self.loaded.append(self)
    }

    /// The model at a URL: an .xcdatamodeld (its current version), an .xcdatamodel, or its `contents`.
    public convenience init?(contentsOf url: URL) {
        guard let entities = ModelFile.entities(at: url) else { return nil }
        self.init()
        self.entities = entities
        link()
    }

    /// Every model among the bundles' resources, merged.
    open class func mergedModel(from bundles: [Bundle]?) -> NSManagedObjectModel? {
        let urls = ModelFile.all()
        guard !urls.isEmpty else { return nil }
        let model = NSManagedObjectModel()
        model.entities = urls.flatMap { ModelFile.entities(at: $0) ?? [] }
        model.link()
        return model
    }

    static func named(_ name: String) -> NSManagedObjectModel? {
        ModelFile.all().first { $0.deletingPathExtension().lastPathComponent == name }.flatMap(NSManagedObjectModel.init(contentsOf:))
    }

    /// The entity whose objects are of a class: by its class name, else by its own name.
    func entity(for type: AnyClass) -> NSEntityDescription? {
        let name = String(describing: type)
        return entities.first { $0.managedObjectClassName.split(separator: ".").last.map(String.init) == name }
            ?? entities.first { $0.name == name }
    }

    func link() {
        let byName = entitiesByName
        for entity in entities {
            if let name = entity.parentName { entity.superentity = byName[name] }
            for relationship in entity.relationshipsByName.values {
                if let name = relationship.destinationName { relationship.destinationEntity = byName[name] }
                if let name = relationship.inverseName { relationship.inverseRelationship = relationship.destinationEntity?.relationshipsByName[name] }
            }
        }
        for entity in entities { entity.subentities = entities.filter { $0.superentity === entity } }
    }
}

open class NSEntityDescription: NSObject {
    public var name: String?
    public var managedObjectClassName: String = "NSManagedObject"
    public var isAbstract = false
    public internal(set) var attributesByName: [String: NSAttributeDescription] = [:]
    public internal(set) var relationshipsByName: [String: NSRelationshipDescription] = [:]
    public internal(set) weak var superentity: NSEntityDescription?
    public internal(set) var subentities: [NSEntityDescription] = []
    var parentName: String?
    /// Setting them is how a model made in code says what an entity has.
    public var properties: [NSPropertyDescription] {
        get { Array(attributesByName.values) + Array(relationshipsByName.values) }
        set {
            attributesByName = [:]; relationshipsByName = [:]
            for property in newValue {
                if let attribute = property as? NSAttributeDescription { attributesByName[attribute.name] = attribute }
                if let relationship = property as? NSRelationshipDescription { relationshipsByName[relationship.name] = relationship }
            }
        }
    }
    public var propertiesByName: [String: NSPropertyDescription] {
        var all: [String: NSPropertyDescription] = attributesByName
        for (key, value) in relationshipsByName { all[key] = value }
        return all
    }
    var allSubentities: [NSEntityDescription] { subentities.flatMap { [$0] + $0.allSubentities } }

    public class func entity(forEntityName name: String, in context: NSManagedObjectContext) -> NSEntityDescription? {
        context.model?.entitiesByName[name]
    }

    /// A new object of the entity named so, of the class it names, inserted into the context.
    public class func insertNewObject(forEntityName name: String, into context: NSManagedObjectContext) -> NSManagedObject {
        guard let entity = context.model?.entitiesByName[name] else { fatalError("No entity named \(name) in the context's model") }
        return Classes.type(for: entity).init(entity: entity, insertInto: context)
    }
}

open class NSPropertyDescription: NSObject {
    public var name: String = ""
    public var isOptional = true
    public var isTransient = false
}

open class NSAttributeDescription: NSPropertyDescription {
    public enum AttributeType: UInt, Sendable {
        case undefinedAttributeType = 0, integer16AttributeType = 100, integer32AttributeType = 200, integer64AttributeType = 300
        case decimalAttributeType = 400, doubleAttributeType = 500, floatAttributeType = 600, stringAttributeType = 700
        case booleanAttributeType = 800, dateAttributeType = 900, binaryDataAttributeType = 1000, uuidAttributeType = 1100
        case uriAttributeType = 1200, transformableAttributeType = 1800, objectIDAttributeType = 2000, compositeAttributeType = 2100
    }
    public var attributeType: AttributeType = .undefinedAttributeType
    public var defaultValue: Any?
    public var attributeValueClassName: String?
    var usesScalarValueType = false
}

open class NSRelationshipDescription: NSPropertyDescription {
    public enum DeleteRule: UInt, Sendable { case noActionDeleteRule, nullifyDeleteRule, cascadeDeleteRule, denyDeleteRule }
    public weak var destinationEntity: NSEntityDescription?
    public weak var inverseRelationship: NSRelationshipDescription?
    public var deleteRule: DeleteRule = .nullifyDeleteRule
    public var maxCount = 1
    public var minCount = 0
    public var isOrdered = false
    public var isToMany: Bool { maxCount != 1 }
    var destinationName: String?
    var inverseName: String?
}

/// Model files, among the app's resources, and what they say.
enum ModelFile {
    /// Every .xcdatamodeld among the app's resources: in the main bundle, and in the resource bundles
    /// SwiftPM writes beside the executable (`<Package>_<Target>.resources`), two levels down at most.
    static func all() -> [URL] {
        var roots = [Bundle.main.bundleURL, Bundle.main.resourceURL, Bundle.main.executableURL?.deletingLastPathComponent()].compactMap { $0 }
        roots += Bundle.allBundles.compactMap(\.resourceURL)
        let fm = FileManager.default
        func children(_ url: URL) -> [URL] { (try? fm.contentsOfDirectory(at: url, includingPropertiesForKeys: nil)) ?? [] }
        var found = Set<URL>()
        for root in Set(roots.map(\.standardizedFileURL)) {
            for item in children(root) {
                if ["xcdatamodeld", "momd"].contains(item.pathExtension) { found.insert(item) }
                else if ["resources", "bundle"].contains(item.pathExtension) {
                    for inner in children(item) {
                        if ["xcdatamodeld", "momd"].contains(inner.pathExtension) { found.insert(inner) }
                        else if inner.hasDirectoryPath || inner.lastPathComponent == "Resources" {
                            for deeper in children(inner) where ["xcdatamodeld", "momd"].contains(deeper.pathExtension) { found.insert(deeper) }
                        }
                    }
                }
            }
        }
        return found.sorted { $0.path < $1.path }
    }

    static func entities(at url: URL) -> [NSEntityDescription]? {
        var contents = url
        // (A model of iOS's name, `momd`, is its source here, the file the build plugin writes or the folder an app's was:
        // a compiled one is not readable.)
        var isFolder: ObjCBool = false
        _ = FileManager.default.fileExists(atPath: url.path, isDirectory: &isFolder)
        if url.pathExtension == "xcdatamodeld" || url.pathExtension == "momd" && isFolder.boolValue {
            let current = (try? PropertyListSerialization.propertyList(from: Data(contentsOf: url.appendingPathComponent(".xccurrentversion")), format: nil) as? [String: Any])?["_XCCurrentVersionName"] as? String
            let version = current ?? (try? FileManager.default.contentsOfDirectory(atPath: url.path))?.sorted().last { $0.hasSuffix(".xcdatamodel") }
            guard let version else { return nil }
            contents = url.appendingPathComponent(version).appendingPathComponent("contents")
        } else if url.pathExtension == "xcdatamodel" {
            contents = url.appendingPathComponent("contents")
        }
        guard let data = try? Data(contentsOf: contents) else { return nil }
        let reader = Reader()
        let parser = XMLParser(data: data)
        parser.delegate = reader
        guard parser.parse() else { return nil }
        return reader.entities
    }

    final class Reader: NSObject, XMLParserDelegate {
        var entities: [NSEntityDescription] = []
        func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes a: [String: String] = [:]) {
            switch name {
            case "entity":
                let entity = NSEntityDescription()
                entity.name = a["name"]
                entity.managedObjectClassName = a["representedClassName"] ?? a["name"] ?? "NSManagedObject"
                entity.isAbstract = a["isAbstract"] == "YES"
                entity.parentName = a["parentEntity"]
                entities.append(entity)
            case "attribute":
                guard let entity = entities.last, let key = a["name"] else { return }
                let attribute = NSAttributeDescription()
                attribute.name = key
                attribute.isOptional = a["optional"] == "YES"
                attribute.isTransient = a["transient"] == "YES"
                attribute.usesScalarValueType = a["usesScalarValueType"] == "YES"
                attribute.attributeType = Self.type(a["attributeType"])
                attribute.attributeValueClassName = a["customClassName"]
                attribute.defaultValue = Self.value(a["defaultValueString"], attribute.attributeType)
                    // An optional attribute with no default stays nil, a scalar one too (its accessor reads 0):
                    // the oracle's NSFetchedResultsController puts such an object in a section named "".
                    ?? (!attribute.isOptional ? Self.zero(attribute.attributeType) : nil)
                entity.attributesByName[key] = attribute
            case "relationship":
                guard let entity = entities.last, let key = a["name"] else { return }
                let relationship = NSRelationshipDescription()
                relationship.name = key
                relationship.isOptional = a["optional"] == "YES"
                relationship.destinationName = a["destinationEntity"]
                relationship.inverseName = a["inverseName"]
                relationship.maxCount = a["toMany"] == "YES" ? Int(a["maxCount"] ?? "") ?? 0 : 1
                relationship.minCount = Int(a["minCount"] ?? "") ?? 0
                relationship.isOrdered = a["ordered"] == "YES"
                relationship.deleteRule = ["No Action": .noActionDeleteRule, "Cascade": .cascadeDeleteRule, "Deny": .denyDeleteRule][a["deletionRule"] ?? ""] ?? .nullifyDeleteRule
                entity.relationshipsByName[key] = relationship
            default:
                break
            }
        }

        static func type(_ name: String?) -> NSAttributeDescription.AttributeType {
            switch name {
            case "Integer 16": return .integer16AttributeType
            case "Integer 32": return .integer32AttributeType
            case "Integer 64": return .integer64AttributeType
            case "Decimal": return .decimalAttributeType
            case "Double": return .doubleAttributeType
            case "Float": return .floatAttributeType
            case "String": return .stringAttributeType
            case "Boolean": return .booleanAttributeType
            case "Date": return .dateAttributeType
            case "Binary": return .binaryDataAttributeType
            case "UUID": return .uuidAttributeType
            case "URI": return .uriAttributeType
            case "Transformable": return .transformableAttributeType
            default: return .undefinedAttributeType
            }
        }

        static func value(_ text: String?, _ type: NSAttributeDescription.AttributeType) -> Any? {
            guard let text else { return nil }
            switch type {
            case .integer16AttributeType: return Int16(text)
            case .integer32AttributeType: return Int32(text)
            case .integer64AttributeType: return Int64(text)
            case .doubleAttributeType: return Double(text)
            case .floatAttributeType: return Float(text)
            case .booleanAttributeType: return text == "YES" || text == "1" || text == "true"
            case .stringAttributeType: return text
            case .dateAttributeType: return Double(text).map { Date(timeIntervalSinceReferenceDate: $0) }
            default: return nil
            }
        }

        static func zero(_ type: NSAttributeDescription.AttributeType) -> Any? {
            switch type {
            case .integer16AttributeType: return Int16(0)
            case .integer32AttributeType: return Int32(0)
            case .integer64AttributeType: return Int64(0)
            case .doubleAttributeType: return Double(0)
            case .floatAttributeType: return Float(0)
            case .booleanAttributeType: return false
            default: return nil
            }
        }
    }
}

public typealias NSAttributeType = NSAttributeDescription.AttributeType
public typealias NSDeleteRule = NSRelationshipDescription.DeleteRule
