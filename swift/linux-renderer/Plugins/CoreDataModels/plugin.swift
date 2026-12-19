// The classes Xcode generates for a Core Data model's entities (codegen "Class Definition", and the
// properties of "Category/Extension"), generated on Linux from the same .xcdatamodeld, into the target
// that holds it, as Xcode compiles them into the app's module; and the model as the target's resource
// <Name>.momd, where Xcode puts the compiled model (Bundle.module, NSPersistentContainer(name:)).
import Foundation
import PackagePlugin

@main
struct CoreDataModels: BuildToolPlugin {
    func createBuildCommands(context: PluginContext, target: Target) throws -> [Command] {
        guard let target = target as? SourceModuleTarget else { return [] }
        // A target folder may be a link (an app's sources linked into its host): its target is read.
        let root = URL(fileURLWithPath: target.directory.string).resolvingSymlinksInPath()
        var models: [URL] = []
        if let items = FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil) {
            for case let url as URL in items where url.pathExtension == "xcdatamodeld" {
                // A model linked into a mirror (objc-free.mjs) is read where it is.
                models.append(url.resolvingSymlinksInPath())
                items.skipDescendants()
            }
        }
        let tool = try context.tool(named: "motu-coredata-codegen")
        return models.map { model in
            let name = model.deletingPathExtension().lastPathComponent
            let output = context.pluginWorkDirectory.appending("\(name)+CoreDataClasses.swift")
            // The compiled model's name, as a resource of the target (Bundle.module's <Name>.momd).
            let compiled = context.pluginWorkDirectory.appending("\(name).momd")
            let inputs = (FileManager.default.enumerator(at: model, includingPropertiesForKeys: nil)?.compactMap { $0 as? URL } ?? [])
                .filter { $0.lastPathComponent == "contents" || $0.lastPathComponent == ".xccurrentversion" }
                .map { Path($0.path) }
            return .buildCommand(
                displayName: "Core Data classes of \(model.lastPathComponent)",
                executable: tool.path,
                // The module qualifies the model's unqualified class names (Objective-C names on iOS).
                arguments: [model.path, output.string, compiled.string, target.moduleName],
                inputFiles: inputs,
                outputFiles: [output, compiled]
            )
        }
    }
}
