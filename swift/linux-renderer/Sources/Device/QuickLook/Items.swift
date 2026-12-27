// What Quick Look shows without the app wrapping it (Apple's documentation: QLPreviewItem, "NSURL conforms").
import Foundation

extension NSURL: QLPreviewItem {
    public var previewItemURL: URL? { self as URL }
    public var previewItemTitle: String? { lastPathComponent }
}
