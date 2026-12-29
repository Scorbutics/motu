// QuickLookThumbnailing by its documentation: a picture's thumbnail is the picture, and no other file has one here
// (a page of a document is drawn by nothing on Linux): the request fails, as for a kind of file iOS cannot read.
import AppleAdditions
import Foundation
import MotuCoreGraphics
import UIKit

public let QLThumbnailErrorDomain = "QLThumbnailErrorDomain"
public struct QLThumbnailError: Error, CustomNSError, Sendable {
    public enum Code: Int, Sendable { case generationFailed, savingToURLFailed, noCachedThumbnail, noCloudThumbnail, requestInvalid, requestCancelled }
    public let code: Code
    public init(_ code: Code) { self.code = code }
    public static var errorDomain: String { QLThumbnailErrorDomain }
    public var errorCode: Int { code.rawValue }
}
public final class QLThumbnailRepresentation: NSObject, @unchecked Sendable {
    public enum RepresentationType: Int, Sendable { case icon, lowQualityThumbnail, thumbnail }
    public let type: RepresentationType, uiImage: UIImage
    init(_ image: UIImage) { type = .thumbnail; uiImage = image }
    public var cgImage: CGImage { uiImage.cgImage! }
    public var contentRect: CGRect { CGRect(origin: .zero, size: uiImage.size) }
}
public final class QLThumbnailGenerator: NSObject, @unchecked Sendable {
    public static let shared = QLThumbnailGenerator()
    public final class Request: NSObject, @unchecked Sendable {
        public struct RepresentationTypes: OptionSet, Sendable {
            public let rawValue: UInt
            public init(rawValue: UInt) { self.rawValue = rawValue }
            public static let icon = Self(rawValue: 1), lowQualityThumbnail = Self(rawValue: 2), thumbnail = Self(rawValue: 4), all = Self(rawValue: .max)
        }
        let url: URL
        public let size: CGSize, scale: CGFloat, representationTypes: RepresentationTypes
        public var minimumDimension: CGFloat = 0, iconMode = false
        public init(fileAt url: URL, size: CGSize, scale: CGFloat, representationTypes: RepresentationTypes) { self.url = url; self.size = size; self.scale = scale; self.representationTypes = representationTypes }
    }
    private func made(_ request: Request) -> QLThumbnailRepresentation? { UIImage(contentsOfFile: request.url.path).map(QLThumbnailRepresentation.init) }
    public func generateBestRepresentation(for request: Request, completion: @escaping @Sendable (QLThumbnailRepresentation?, (any Error)?) -> Void) { let it = made(request); completion(it, it == nil ? QLThumbnailError(.generationFailed) : nil) }
    public func generateBestRepresentation(for request: Request) async throws -> QLThumbnailRepresentation { guard let it = made(request) else { throw QLThumbnailError(.generationFailed) }; return it }
    public func generateRepresentations(for request: Request, update: ((QLThumbnailRepresentation?, QLThumbnailRepresentation.RepresentationType, (any Error)?) -> Void)?) { let it = made(request); update?(it, .thumbnail, it == nil ? QLThumbnailError(.generationFailed) : nil) }
    public func cancel(_ request: Request) {}
}
