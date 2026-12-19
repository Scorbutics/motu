// IndexPath's two-level accessors: `item`, `section` and `init(item:section:)` are Foundation's on
// iOS, `row` and `init(row:section:)` UIKit's (which every SwiftUI file sees). swift-corelibs-foundation
// has neither. A two-index path: the section first, as Apple documents.
import Foundation

extension IndexPath {
    public init(item: Int, section: Int) { self.init(indexes: [section, item]) }
    public init(row: Int, section: Int) { self.init(indexes: [section, row]) }

    public var section: Int {
        get { self[0] }
        set { self[0] = newValue }
    }
    public var item: Int {
        get { self[1] }
        set { self[1] = newValue }
    }
    public var row: Int {
        get { self[1] }
        set { self[1] = newValue }
    }
}
