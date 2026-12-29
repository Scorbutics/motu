// `import CoreGraphics` (by alias, MotuCoreGraphics: a module named CoreGraphics would turn on the engine's
// own `#if canImport(CoreGraphics)`): the engine's paths, colours and geometry, and the rest of what apps
// name. A BITMAP IS NOT DRAWN HERE: no image is decoded into a CGImage and no context has pixels, so every
// way to make one from pixels answers nil, as Core Graphics does when it cannot. What a view draws in the
// context UIKit hands it is recorded, and drawn with the view (Recording.swift); in any other it is lost. Images shown by views do not come this way: UIImage keeps its file, and the CGImage it gives
// stands for that file, with the size its header says (BitmapFile).
@_exported import OpenCoreGraphicsShims
import AppleAdditions
import CMotuInit
import typealias AppleAdditions.CFString
import typealias AppleAdditions.CFDictionary
import typealias AppleAdditions.CFArray
import typealias AppleAdditions.CFData
import typealias AppleAdditions.CFURL
import Foundation

public typealias CGGlyph = UInt16
public typealias CGFontIndex = UInt16

// MARK: - Images

public enum CGImageAlphaInfo: UInt32, Sendable { case none = 0, premultipliedLast, premultipliedFirst, last, first, noneSkipLast, noneSkipFirst, alphaOnly }
public enum CGImageByteOrderInfo: UInt32, Sendable { case orderMask = 0x7000, orderDefault = 0, order16Little = 0x1000, order32Little = 0x2000, order16Big = 0x3000, order32Big = 0x4000 }

public struct CGBitmapInfo: OptionSet, Sendable {
    public let rawValue: UInt32
    public init(rawValue: UInt32) { self.rawValue = rawValue }
    public init(alpha: CGImageAlphaInfo) { rawValue = alpha.rawValue }
    public static let alphaInfoMask = CGBitmapInfo(rawValue: 0x1F), floatInfoMask = CGBitmapInfo(rawValue: 0xF00), floatComponents = CGBitmapInfo(rawValue: 0x100)
    public static let byteOrderMask = CGBitmapInfo(rawValue: 0x7000), byteOrderDefault = CGBitmapInfo([])
    public static let byteOrder16Little = CGBitmapInfo(rawValue: 0x1000), byteOrder32Little = CGBitmapInfo(rawValue: 0x2000), byteOrder16Big = CGBitmapInfo(rawValue: 0x3000), byteOrder32Big = CGBitmapInfo(rawValue: 0x4000)
}

/// Bytes an image would be made from: kept, and given back.
public final class CGDataProvider: NSObject, @unchecked Sendable {
    public let data: CFData?
    public init?(data: CFData) { self.data = data }
    public init?(url: CFURL) {
        guard let bytes = try? Data(contentsOf: url as URL) else { return nil }
        data = bytes as CFData
    }
    public convenience init?(filename: UnsafePointer<CChar>) {
        guard let bytes = FileManager.default.contents(atPath: String(cString: filename)) else { return nil }
        self.init(data: bytes as CFData)
    }
}

extension CGImage {
    public convenience init?(width: Int, height: Int, bitsPerComponent: Int, bitsPerPixel: Int, bytesPerRow: Int, space: CGColorSpace, bitmapInfo: CGBitmapInfo, provider: CGDataProvider, decode: UnsafePointer<CGFloat>?, shouldInterpolate: Bool, intent: CGColorRenderingIntent) { return nil }
    public convenience init?(maskWidth: Int, height: Int, bitsPerComponent: Int, bitsPerPixel: Int, bytesPerRow: Int, provider: CGDataProvider, decode: UnsafePointer<CGFloat>?, shouldInterpolate: Bool) { return nil }
    public convenience init?(jpegDataProviderSource: CGDataProvider, decode: UnsafePointer<CGFloat>?, shouldInterpolate: Bool, intent: CGColorRenderingIntent) { return nil }
    public convenience init?(pngDataProviderSource: CGDataProvider, decode: UnsafePointer<CGFloat>?, shouldInterpolate: Bool, intent: CGColorRenderingIntent) { return nil }
    public var width: Int { BitmapFile.of(self)?.width ?? 0 }
    public var height: Int { BitmapFile.of(self)?.height ?? 0 }
    public var bitsPerComponent: Int { width > 0 ? 8 : 0 }
    public var bitsPerPixel: Int { width > 0 ? 32 : 0 }
    public var bytesPerRow: Int { width * 4 }
    public var isMask: Bool { false }
    public var colorSpace: CGColorSpace? { nil }
    public var alphaInfo: CGImageAlphaInfo { .none }
    public var bitmapInfo: CGBitmapInfo { [] }
    public var byteOrderInfo: CGImageByteOrderInfo { .orderDefault }
    public var dataProvider: CGDataProvider? { nil }
    public var decode: UnsafePointer<CGFloat>? { nil }
    public var shouldInterpolate: Bool { false }
    public var renderingIntent: CGColorRenderingIntent { .defaultIntent }
    public var utType: CFString? { nil }
    public func copy() -> CGImage? { self }
    public func copy(colorSpace space: CGColorSpace) -> CGImage? { self }
    /// The part of its pixels in the rectangle.
    public func cropping(to rect: CGRect) -> CGImage? {
        guard let file = BitmapFile.of(self), file.width > 0 else { return nil }
        let part = rect.integral.intersection(CGRect(x: 0, y: 0, width: file.width, height: file.height))
        guard !part.isNull, part.width > 0, part.height > 0 else { return nil }
        return CGPicture.image([CGDrawing(.image(self, CGRect(x: -part.minX, y: -part.minY, width: CGFloat(file.width), height: CGFloat(file.height))))], size: part.size, scale: 1)
    }
    public func masking(_ mask: CGImage) -> CGImage? { nil }
}

/// An image by its file, or by its name in the bundle: what a CGImage that UIKit gave stands for.
public struct BitmapFile: Sendable {
    /// What UIImage was made from.
    public var name: String
    /// In pixels, as a PNG's, a JPEG's or a GIF's header says; 0 where it is not known (a catalog's name).
    public var width = 0, height = 0

    // One CGImage for each name, kept as long as the app runs.
    nonisolated(unsafe) private static var images: [String: CGImage] = [:]
    nonisolated(unsafe) private static var files: [ObjectIdentifier: BitmapFile] = [:]
    private static let lock = NSLock()

    public static func of(_ image: CGImage) -> BitmapFile? { lock.withLock { files[ObjectIdentifier(image)] } }

    public static func image(named name: String) -> CGImage {
        lock.lock()
        defer { lock.unlock() }
        if let image = images[name] { return image }
        // The engine's CGImage is an empty class that only its own module can make.
        let image = Unmanaged<CGImage>.fromOpaque(motu_empty_object_make(unsafeBitCast(CGImage.self, to: UnsafeRawPointer.self))).takeRetainedValue()
        let size = name.hasPrefix("/") ? size(FileManager.default.contents(atPath: name) ?? Data()) : nil
        images[name] = image
        files[ObjectIdentifier(image)] = BitmapFile(name: name, width: size?.0 ?? 0, height: size?.1 ?? 0)
        return image
    }

    /// The size a PNG's IHDR, a JPEG's frame header or a GIF's screen says.
    static func size(_ data: Data) -> (Int, Int)? {
        let b = [UInt8](data)
        func big(_ at: Int, _ count: Int) -> Int { b[at..<at + count].reduce(0) { $0 << 8 | Int($1) } }
        if b.count > 24, b.starts(with: [0x89, 0x50, 0x4E, 0x47]) { return (big(16, 4), big(20, 4)) }
        if b.count > 10, b.starts(with: Array("GIF8".utf8)) { return (Int(b[6]) | Int(b[7]) << 8, Int(b[8]) | Int(b[9]) << 8) }
        guard b.count > 4, b[0] == 0xFF, b[1] == 0xD8 else { return nil }
        var at = 2
        while at + 9 < b.count, b[at] == 0xFF {
            let marker = b[at + 1]
            if (0xC0...0xCF).contains(marker), ![0xC4, 0xC8, 0xCC].contains(marker) { return (big(at + 7, 2), big(at + 5, 2)) }
            at += marker == 0xFF ? 1 : 2 + big(at + 2, 2)
        }
        return nil
    }
}

// MARK: - Colours

public func CGColorSpaceCreateDeviceRGB() -> CGColorSpace { CGColorSpace(name: CGColorSpace.sRGB)! }
public func CGColorSpaceCreateDeviceGray() -> CGColorSpace { CGColorSpace(name: CGColorSpace.genericGrayGamma2_2)! }

public struct CGGradientDrawingOptions: OptionSet, Sendable {
    public let rawValue: UInt32
    public init(rawValue: UInt32) { self.rawValue = rawValue }
    public static let drawsBeforeStartLocation = CGGradientDrawingOptions(rawValue: 1), drawsAfterEndLocation = CGGradientDrawingOptions(rawValue: 2)
}

public final class CGGradient: NSObject, @unchecked Sendable {
    /// Red, green, blue and alpha of each colour.
    public let colors: [CGFloat], locations: [CGFloat]
    public init?(colorSpace space: CGColorSpace, colorComponents components: UnsafePointer<CGFloat>, locations: UnsafePointer<CGFloat>?, count: Int) {
        let n = space.numberOfComponents + 1
        colors = (0 ..< count).flatMap { i in (n == 2 ? [0, 0, 0, 1] : [0, 1, 2, 3]).map { n == 2 || n == 4 ? components[i * n + $0] : 0 } }
        self.locations = locations.map { Array(UnsafeBufferPointer(start: $0, count: count)) } ?? []
    }
    public init?(colorsSpace space: CGColorSpace?, colors: CFArray, locations: UnsafePointer<CGFloat>?) {
        self.colors = (0 ..< colors.count).flatMap { (colors[$0] as? CGColor)?.motuComponents ?? [0, 0, 0, 0] }; self.locations = locations.map { Array(UnsafeBufferPointer(start: $0, count: colors.count)) } ?? []
    }
}

public final class CGFont: NSObject, @unchecked Sendable {
    /// The font's file, as it was given.
    public let motuFile: Data?
    public init?(_ provider: CGDataProvider) {
        guard let data = provider.data as Data?, data.count > 12, [0x0001_0000, 0x4F54_544F, 0x7472_7565].contains(Self.number(data, 0, 4)) else { return nil }
        motuFile = data
    }
    public init?(_ name: CFString) { return nil }
    public var postScriptName: CFString? { name(6) }
    public var fullName: CFString? { name(4) }

    private static func number(_ data: Data, _ at: Int, _ count: Int) -> Int {
        guard at >= 0, at + count <= data.count else { return 0 }
        return data[(data.startIndex + at)..<(data.startIndex + at + count)].reduce(0) { $0 << 8 | Int($1) }
    }
    /// One of the names in the file's `name` table (the OpenType specification's).
    private func name(_ id: Int) -> CFString? {
        guard let data = motuFile else { return nil }
        for table in 0..<Self.number(data, 4, 2) where Self.number(data, 12 + table * 16, 4) == 0x6E61_6D65 {
            let start = Self.number(data, 12 + table * 16 + 8, 4), strings = start + Self.number(data, start + 4, 2)
            for record in 0..<Self.number(data, start + 2, 2) {
                let at = start + 6 + record * 12
                guard Self.number(data, at + 6, 2) == id else { continue }
                let from = strings + Self.number(data, at + 10, 2), length = Self.number(data, at + 8, 2)
                guard from + length <= data.count else { continue }
                let bytes = data[(data.startIndex + from)..<(data.startIndex + from + length)]
                if let text = String(data: bytes, encoding: Self.number(data, at, 2) == 1 ? .macOSRoman : .utf16BigEndian), !text.isEmpty { return text as NSString }
            }
        }
        return nil
    }
}

public final class CGLayer: NSObject, @unchecked Sendable {
    public let size: CGSize, context: CGContext?
    public init?(_ context: CGContext, size: CGSize, auxiliaryInfo: CFDictionary?) { self.size = size; self.context = CGContext() }
}

// MARK: - Contexts

public enum CGPathDrawingMode: Int32, Sendable { case fill = 0, eoFill, stroke, fillStroke, eoFillStroke }
public enum CGTextDrawingMode: Int32, Sendable { case fill = 0, stroke, fillStroke, invisible, fillClip, strokeClip, fillStrokeClip, clip }
public enum CGInterpolationQuality: Int32, Sendable { case `default` = 0, none, low, high, medium }

extension CGContext {
    /// A bitmap of its own, whose pixels its image has (makeImage()). One in the app's memory is not made: nothing would
    /// be written there.
    public convenience init?(data: UnsafeMutableRawPointer?, width: Int, height: Int, bitsPerComponent: Int, bytesPerRow: Int, space: CGColorSpace, bitmapInfo: UInt32) {
        guard data == nil, width > 0, height > 0 else { return nil }
        self.init()
        // Its y goes up, from its bottom.
        CGRecording.begin(self, ctm: CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: CGFloat(height)), bitmap: (width, height))
    }
    public convenience init?(_ url: CFURL, mediaBox: UnsafePointer<CGRect>?, _ auxiliaryInfo: CFDictionary?) { return nil }
    public convenience init?(consumer: CGDataConsumer, mediaBox: UnsafePointer<CGRect>?, _ auxiliaryInfo: CFDictionary?) { return nil }
    public var data: UnsafeMutableRawPointer? { nil }
    public var bitsPerComponent: Int { width > 0 ? 8 : 0 }
    public var bitsPerPixel: Int { width > 0 ? 32 : 0 }
    public var bytesPerRow: Int { width * 4 }
    public var colorSpace: CGColorSpace? { nil }
    public var alphaInfo: CGImageAlphaInfo { .none }
    public var bitmapInfo: CGBitmapInfo { [] }
}

// MARK: - PDF

public enum CGPDFBox: Int32, Sendable { case mediaBox = 0, cropBox, bleedBox, trimBox, artBox }
/// A PDF file is not read here: there is no document.
public final class CGPDFDocument: NSObject, @unchecked Sendable {
    public init?(_ url: CFURL) { return nil }
    public init?(_ provider: CGDataProvider) { return nil }
    public var numberOfPages: Int { 0 }
    public var isEncrypted: Bool { false }
    public var isUnlocked: Bool { true }
    public func page(at pageNumber: Int) -> CGPDFPage? { nil }
}
public final class CGPDFPage: NSObject, @unchecked Sendable {
    public var pageNumber: Int { 0 }
    public var rotationAngle: Int32 { 0 }
    public func getBoxRect(_ box: CGPDFBox) -> CGRect { .zero }
}
extension CGContext { public func drawPDFPage(_ page: CGPDFPage) {} }

// MARK: - Paths and transforms

public func CGAffineTransformMake(_ a: CGFloat, _ b: CGFloat, _ c: CGFloat, _ d: CGFloat, _ tx: CGFloat, _ ty: CGFloat) -> CGAffineTransform { CGAffineTransform(a: a, b: b, c: c, d: d, tx: tx, ty: ty) }
public func CGAffineTransformMakeTranslation(_ tx: CGFloat, _ ty: CGFloat) -> CGAffineTransform { CGAffineTransform(translationX: tx, y: ty) }
public func CGAffineTransformMakeScale(_ sx: CGFloat, _ sy: CGFloat) -> CGAffineTransform { CGAffineTransform(scaleX: sx, y: sy) }
public func CGAffineTransformConcat(_ a: CGAffineTransform, _ b: CGAffineTransform) -> CGAffineTransform { a.concatenating(b) }
public func CGAffineTransformInvert(_ t: CGAffineTransform) -> CGAffineTransform { t.inverted() }
public func CGAffineTransformTranslate(_ t: CGAffineTransform, _ x: CGFloat, _ y: CGFloat) -> CGAffineTransform { t.translatedBy(x: x, y: y) }
public func CGAffineTransformScale(_ t: CGAffineTransform, _ x: CGFloat, _ y: CGFloat) -> CGAffineTransform { t.scaledBy(x: x, y: y) }
public func CGAffineTransformRotate(_ t: CGAffineTransform, _ angle: CGFloat) -> CGAffineTransform { t.rotated(by: angle) }
public func CGAffineTransformIsIdentity(_ t: CGAffineTransform) -> Bool { t == .identity }
public func CGPointApplyAffineTransform(_ p: CGPoint, _ t: CGAffineTransform) -> CGPoint { p.applying(t) }
public func CGSizeApplyAffineTransform(_ s: CGSize, _ t: CGAffineTransform) -> CGSize { s.applying(t) }
public func CGRectApplyAffineTransform(_ r: CGRect, _ t: CGAffineTransform) -> CGRect { r.applying(t) }
public func CGAffineTransformMakeRotation(_ angle: CGFloat) -> CGAffineTransform { CGAffineTransform(rotationAngle: angle) }

extension CGPath {
    /// Whether a point is inside, by the winding of the path's outline around it (curves as 32 lines each).
    public func contains(_ point: CGPoint, using rule: CGPathFillRule = .winding, transform: CGAffineTransform = .identity) -> Bool {
        var winding = 0, at = CGPoint.zero, start = CGPoint.zero
        // An edge that crosses the half line to the point's right.
        func line(to end: CGPoint) {
            let a = at.applying(transform), b = end.applying(transform); at = end
            guard (a.y <= point.y) != (b.y <= point.y), a.x + (point.y - a.y) / (b.y - a.y) * (b.x - a.x) > point.x else { return }
            winding += b.y > a.y ? 1 : -1
        }
        func curve(_ place: (CGFloat) -> CGPoint) { for i in 1 ... 32 { line(to: place(CGFloat(i) / 32)) } }
        for element in elements {
            switch element {
            case let .moveToPoint(p): line(to: start); at = p; start = p
            case let .addLineToPoint(p): line(to: p)
            case let .addQuadCurveToPoint(c, e):
                let s = at
                curve { t in let u = 1 - t; let a = u * u, b = 2 * u * t, d = t * t
                    return CGPoint(x: a * s.x + b * c.x + d * e.x, y: a * s.y + b * c.y + d * e.y) }
            case let .addCurveToPoint(c, k, e):
                let s = at
                curve { t in let u = 1 - t; let a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, f = t * t * t
                    return CGPoint(x: a * s.x + b * c.x + d * k.x + f * e.x, y: a * s.y + b * c.y + d * k.y + f * e.y) }
            case .closeSubpath: line(to: start)
            }
        }
        line(to: start)
        return rule == .evenOdd ? winding & 1 != 0 : winding != 0
    }
}

extension CGColorSpace {
    /// The names of greys lit otherwise, which nothing is drawn in here.
    private static func named(_ name: String) -> CoreFoundation.CFString { CFStringCreateWithCString(nil, name, CFStringBuiltInEncodings.UTF8.rawValue)! }
    public class var linearGray: CoreFoundation.CFString { named("kCGColorSpaceLinearGray") }
    public class var extendedGray: CoreFoundation.CFString { named("kCGColorSpaceExtendedGray") }
    public class var extendedLinearGray: CoreFoundation.CFString { named("kCGColorSpaceExtendedLinearGray") }
}
extension CGColor {
    public convenience init(genericCMYKCyan cyan: CGFloat, magenta: CGFloat, yellow: CGFloat, black: CGFloat, alpha: CGFloat) {
        self.init(srgbRed: (1 - cyan) * (1 - black), green: (1 - magenta) * (1 - black), blue: (1 - yellow) * (1 - black), alpha: alpha)
    }
}
extension CGColorSpace {
    /// By a name an app writes itself: its `CFString` is Foundation's.
    public convenience init?(name: NSString) {
        guard let name = CFStringCreateWithCString(nil, "\(name)", CFStringBuiltInEncodings.UTF8.rawValue) else { return nil }
        self.init(name: name)
    }
}

/// Passed as a function (`reduce(.null, CGRectUnion)`).
public func CGRectUnion(_ a: CGRect, _ b: CGRect) -> CGRect { a.union(b) }
public func CGRectIntersection(_ a: CGRect, _ b: CGRect) -> CGRect { a.intersection(b) }

/// Core Graphics' C functions of these names, which newer SDKs give Swift too.
public func CGPointMake(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x, y: y) }
public func CGSizeMake(_ width: CGFloat, _ height: CGFloat) -> CGSize { CGSize(width: width, height: height) }
public func CGRectMake(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat) -> CGRect { CGRect(x: x, y: y, width: width, height: height) }
