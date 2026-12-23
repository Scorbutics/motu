// CoreServices' uniform type identifiers as functions and constants (MobileCoreServices is the same, by its
// older name): the C face of UniformTypeIdentifiers, answered from it.
@_exported import AppleAdditions
import typealias AppleAdditions.CFString
import Foundation
import UniformTypeIdentifiers

private func cf(_ s: String) -> CFString { s as CFString }
private func swift(_ s: CFString) -> String { s as String }

nonisolated(unsafe) public let kUTTagClassFilenameExtension = cf("public.filename-extension")
nonisolated(unsafe) public let kUTTagClassMIMEType = cf("public.mime-type")
nonisolated(unsafe) public let kUTTypeItem = cf("public.item"), kUTTypeContent = cf("public.content"), kUTTypeData = cf("public.data"), kUTTypeText = cf("public.text"), kUTTypePlainText = cf("public.plain-text"), kUTTypeUTF8PlainText = cf("public.utf8-plain-text"), kUTTypeRTF = cf("public.rtf"), kUTTypeHTML = cf("public.html"), kUTTypeJSON = cf("public.json"), kUTTypeURL = cf("public.url"), kUTTypeFileURL = cf("public.file-url"), kUTTypeFolder = cf("public.folder"), kUTTypePDF = cf("com.adobe.pdf"), kUTTypeImage = cf("public.image"), kUTTypeJPEG = cf("public.jpeg"), kUTTypePNG = cf("public.png"), kUTTypeGIF = cf("com.compuserve.gif"), kUTTypeTIFF = cf("public.tiff"), kUTTypeBMP = cf("com.microsoft.bmp"), kUTTypeMovie = cf("public.movie"), kUTTypeVideo = cf("public.video"), kUTTypeAudio = cf("public.audio"), kUTTypeMP3 = cf("public.mp3"), kUTTypeMPEG4 = cf("public.mpeg-4"), kUTTypeQuickTimeMovie = cf("com.apple.quicktime-movie"), kUTTypeZipArchive = cf("public.zip-archive"), kUTTypeSpreadsheet = cf("public.spreadsheet")

// Extension, MIME type, identifier: what files apps send and receive are.
private let known: [(ext: String, mime: String, id: String)] = [
    ("jpg", "image/jpeg", "public.jpeg"), ("jpeg", "image/jpeg", "public.jpeg"), ("png", "image/png", "public.png"), ("gif", "image/gif", "com.compuserve.gif"), ("tiff", "image/tiff", "public.tiff"), ("bmp", "image/bmp", "com.microsoft.bmp"), ("heic", "image/heic", "public.heic"), ("webp", "image/webp", "org.webmproject.webp"), ("svg", "image/svg+xml", "public.svg-image"),
    ("txt", "text/plain", "public.plain-text"), ("html", "text/html", "public.html"), ("css", "text/css", "public.css"), ("csv", "text/csv", "public.comma-separated-values-text"), ("rtf", "text/rtf", "public.rtf"), ("json", "application/json", "public.json"), ("xml", "application/xml", "public.xml"), ("js", "text/javascript", "com.netscape.javascript-source"),
    ("pdf", "application/pdf", "com.adobe.pdf"), ("zip", "application/zip", "public.zip-archive"), ("mp3", "audio/mpeg", "public.mp3"), ("m4a", "audio/x-m4a", "com.apple.m4a-audio"), ("wav", "audio/vnd.wave", "com.microsoft.waveform-audio"), ("mp4", "video/mp4", "public.mpeg-4"), ("mov", "video/quicktime", "com.apple.quicktime-movie"),
]

public func UTTypeCreatePreferredIdentifierForTag(_ tagClass: CFString, _ tag: CFString, _ conformingTo: CFString?) -> Unmanaged<CFString>? {
    let tag = swift(tag).lowercased(), mime = swift(tagClass) == "public.mime-type"
    return known.first { (mime ? $0.mime : $0.ext) == tag }.map { .passRetained(cf($0.id)) }
}
public func UTTypeCopyPreferredTagWithClass(_ identifier: CFString, _ tagClass: CFString) -> Unmanaged<CFString>? {
    let id = swift(identifier), mime = swift(tagClass) == "public.mime-type"
    return known.first { $0.id == id }.map { .passRetained(cf(mime ? $0.mime : $0.ext)) }
}
public func UTTypeConformsTo(_ identifier: CFString, _ conformsTo: CFString) -> Bool {
    let (a, b) = (swift(identifier), swift(conformsTo))
    guard a != b, let x = UTType(a), let y = UTType(b) else { return a == b }
    return x.conforms(to: y)
}
public func UTTypeEqual(_ a: CFString, _ b: CFString) -> Bool { swift(a) == swift(b) }
