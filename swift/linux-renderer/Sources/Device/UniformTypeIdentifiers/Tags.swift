import Foundation

extension UTTagClass: Hashable {}
extension UTType {
    /// No type declares its file name extensions here.
    public var tags: [UTTagClass: [String]] { [:] }
}
extension UTType: Hashable, Codable, CustomStringConvertible {}
