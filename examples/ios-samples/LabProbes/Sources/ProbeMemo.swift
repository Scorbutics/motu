// CoreDataProbe's hand-written entity: Xcode's "Manual/None" codegen, the class and its @NSManaged
// properties written by the app, as most Core Data apps write theirs. On iOS Core Data supplies the
// accessors at run time; on Linux they are supplied at link time (swift/linux-renderer/managed-accessors.mjs).
// It declares its Objective-C name, as Xcode's class files do, and the model names the class by it
// (representedClassName "ProbeMemo"): Linux compiles it without the attribute and finds the class by its
// module (swift/linux-renderer/objc-free.mjs, the CoreDataModels plugin).
import CoreData

@objc(ProbeMemo)
public final class ProbeMemo: NSManagedObject {}

extension ProbeMemo {
    @NSManaged public var text: String?
    @NSManaged public var pinned: Bool
    @NSManaged public var list: ProbeList?
}
