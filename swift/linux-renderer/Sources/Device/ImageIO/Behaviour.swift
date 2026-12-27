// ImageIO, over the images MotuCoreGraphics has (a file each, BitmapFile). A source has one image, an animated file's
// first; what it says of it is its size and orientation; there is no other metadata. A thumbnail is the image drawn
// smaller. A destination holds the first image it is given, written as the file it already is (a PNG or a JPEG).
import AppleAdditions
import AppleStubs
import Foundation
import MotuCoreGraphics

enum Behaviour {
    private static func data(_ source: Any?) -> Data? { (source as? CGImageSource)?._stubValues.stored("data") as? Data }
    private static func source(_ data: Data?) -> CGImageSource? {
        guard let data, type(data) != nil else { return nil }
        let source = CGImageSource()
        source._stubValues.set("data", data)
        return source
    }
    /// What a file's first bytes say it is.
    private static func type(_ data: Data) -> String? {
        let b = [UInt8](data.prefix(12))
        if b.starts(with: [0x89, 0x50, 0x4E, 0x47]) { return "public.png" }
        if b.starts(with: [0xFF, 0xD8, 0xFF]) { return "public.jpeg" }
        if b.starts(with: Array("GIF8".utf8)) { return "com.compuserve.gif" }
        if b.starts(with: Array("RIFF".utf8)), b.suffix(4) == Array("WEBP".utf8)[...] { return "org.webmproject.webp" }
        return nil
    }
    private static func options(_ value: Any?) -> [String: Any] {
        var out: [String: Any] = [:]
        for (key, value) in value as? NSDictionary ?? [:] { if let key = key as? String ?? (key as? NSString).map({ String(describing: $0) }) { out[key] = value } }
        return out
    }
    private static func isOn(_ value: Any?) -> Bool { (value as? Bool) ?? (value as? NSNumber)?.boolValue ?? false }

    private static func thumbnail(_ data: Data, _ options: [String: Any]) -> CGImage? {
        // Without either of these a thumbnail is one the file holds: none is read here.
        guard isOn(options["kCGImageSourceCreateThumbnailFromImageAlways"]) || isOn(options["kCGImageSourceCreateThumbnailFromImageIfAbsent"]), let image = CGPicture.image(data) else { return nil }
        let size = CGSize(width: image.width, height: image.height)
        let most = options["kCGImageSourceThumbnailMaxPixelSize"].flatMap { ($0 as? NSNumber)?.doubleValue ?? ($0 as? CGFloat).map(Double.init) ?? $0 as? Double ?? ($0 as? Int).map(Double.init) }
        guard let most, most > 0, max(size.width, size.height) > most else { return image }
        let by = most / max(size.width, size.height)
        let small = CGSize(width: max(1, (size.width * by).rounded()), height: max(1, (size.height * by).rounded()))
        return CGPicture.image([CGDrawing(.image(image, CGRect(origin: .zero, size: small)))], size: small, scale: 1) ?? image
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        switch symbol {
        case "ImageIO.CGImageSourceUpdateData(_:_:_:)":
            if let data = Arguments.get(arguments, 1, NSData.self) { (arguments.first as? CGImageSource)?._stubValues.set("data", Data(referencing: data)) }
        case "ImageIO.CGImageDestinationAddImage(_:_:_:)":
            guard let to = arguments.first as? CGImageDestination, let file = Arguments.get(arguments, 1, CGImage.self).flatMap(BitmapFile.of), file.name.hasPrefix("/") else { return }
            if to._stubValues.stored("image") == nil, let data = FileManager.default.contents(atPath: file.name) { to._stubValues.set("image", data) }
        case "ImageIO.CGImageDestinationAddImageFromSource(_:_:_:_:)":
            guard let to = arguments.first as? CGImageDestination, arguments.count > 1, let data = data(arguments[1]) else { return }
            if to._stubValues.stored("image") == nil { to._stubValues.set("image", data) }
        default: break
        }
    }

    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        // A key says its own name.
        if symbol.hasPrefix("ImageIO.kCG") { return NSString(string: String(symbol.dropFirst("ImageIO.".count))) }
        switch symbol {
        case "ImageIO.CGImageSourceCreateWithData(_:_:)": return source(Arguments.get(arguments, 0, NSData.self).map { Data(referencing: $0) })
        case "ImageIO.CGImageSourceCreateWithURL(_:_:)": return source((arguments.first as? URL ?? (arguments.first as? NSURL).map { $0 as URL }).flatMap { try? Data(contentsOf: $0) })
        case "ImageIO.CGImageSourceCreateIncremental(_:)": return CGImageSource()
        case "ImageIO.CGImageSourceGetCount(_:)": return data(arguments.first) == nil ? 0 : 1
        case "ImageIO.CGImageSourceGetPrimaryImageIndex(_:)": return 0
        case "ImageIO.CGImageSourceGetType(_:)": return data(arguments.first).flatMap(type).map { NSString(string: $0) }
        case "ImageIO.CGImageSourceGetStatus(_:)", "ImageIO.CGImageSourceGetStatusAtIndex(_:_:)":
            return data(arguments.first) == nil ? CGImageSourceStatus.statusIncomplete : .statusComplete
        case "ImageIO.CGImageSourceCopyPropertiesAtIndex(_:_:_:)":
            guard let data = data(arguments.first), let image = CGPicture.image(data), image.width > 0 else { return nil }
            return NSDictionary(dictionary: [NSString(string: "kCGImagePropertyPixelWidth"): NSNumber(value: image.width), NSString(string: "kCGImagePropertyPixelHeight"): NSNumber(value: image.height), NSString(string: "kCGImagePropertyOrientation"): NSNumber(value: 1)])
        case "ImageIO.CGImageSourceCreateImageAtIndex(_:_:_:)":
            guard Arguments.get(arguments, 1, Int.self) == 0 else { return nil }
            return data(arguments.first).flatMap { CGPicture.image($0) }
        case "ImageIO.CGImageSourceCreateThumbnailAtIndex(_:_:_:)":
            guard Arguments.get(arguments, 1, Int.self) == 0 else { return nil }
            return data(arguments.first).flatMap { thumbnail($0, options(arguments.last)) }
        case "ImageIO.CGImageDestinationCreateWithData(_:_:_:_:)", "ImageIO.CGImageDestinationCreateWithURL(_:_:_:_:)":
            let made = CGImageDestination()
            made._stubValues.set("to", arguments[0])
            return made
        case "ImageIO.CGImageDestinationFinalize(_:)":
            guard let from = arguments.first as? CGImageDestination, let image = from._stubValues.stored("image") as? Data else { return false }
            switch from._stubValues.stored("to") {
            case let data as NSMutableData: data.append(image); return true
            case let url as URL: return (try? image.write(to: url)) != nil
            case let url as NSURL: return (try? image.write(to: url as URL)) != nil
            default: return false
            }
        default: return nil
        }
    }
}
