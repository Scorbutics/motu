// CoreDataProbe's hand-written entity: Xcode's "Manual/None" codegen, the class and its @NSManaged
// properties written by the app, as most Core Data apps write theirs. On iOS Core Data supplies the
// accessors at run time; on Linux they are supplied at link time (swift/linux-renderer/managed-accessors.mjs).
import CoreData

public final class ProbeMemo: NSManagedObject {}

extension ProbeMemo {
    @NSManaged public var text: String?
    @NSManaged public var pinned: Bool
    @NSManaged public var list: ProbeList?
}
