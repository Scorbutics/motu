// `import CoreGraphics` (by alias, MotuCoreGraphics: a module named CoreGraphics would turn on the engine's
// own `#if canImport(CoreGraphics)`): the engine's paths, colours and geometry, and the rest of what apps
// name. A BITMAP IS NOT DRAWN HERE: no image is decoded into a CGImage and no context has pixels, so every
// way to make one from pixels answers nil, as Core Graphics does when it cannot, and drawing into one does
// nothing. Images shown by views do not come this way: UIImage keeps its file, and the CGImage it gives
// stands for that file, with the size its header says (BitmapFile).
@_exported import OpenCoreGraphicsShims
import AppleAdditions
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
    public var bitsPerComponent: Int { 0 }
    public var bitsPerPixel: Int { 0 }
    public var bytesPerRow: Int { 0 }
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
    public func cropping(to rect: CGRect) -> CGImage? { nil }
    public func masking(_ mask: CGImage) -> CGImage? { nil }
}

/// An image by its file, or by its name in the bundle: what a CGImage that UIKit gave stands for.
public struct BitmapFile: Sendable {
    /// What UIImage was made from.
    public var name: String
    /// In pixels, as a PNG's or a JPEG's header says; 0 where it is not known (a catalog's name).
    public var width = 0, height = 0

    // One CGImage for each name, kept as long as the app runs.
    nonisolated(unsafe) private static var images: [String: CGImage] = [:]
    nonisolated(unsafe) private static var files: [ObjectIdentifier: BitmapFile] = [:]
    private static let lock = NSLock()

    public static func of(_ image: CGImage) -> BitmapFile? { lock.withLock { files[ObjectIdentifier(image)] } }

    public static func image(named name: String) -> CGImage {
        lock.withLock {
            if let image = images[name] { return image }
            // The engine's CGImage is an empty class that only its own module can make.
            let image = Unmanaged<CGImage>.fromOpaque(allocateObject(unsafeBitCast(CGImage.self, to: UnsafeRawPointer.self), headerSize, 15)).takeRetainedValue()
            let size = name.hasPrefix("/") ? size(FileManager.default.contents(atPath: name) ?? Data()) : nil
            images[name] = image
            files[ObjectIdentifier(image)] = BitmapFile(name: name, width: size?.0 ?? 0, height: size?.1 ?? 0)
            return image
        }
    }

    /// An object with no stored properties: its header alone.
    private static let headerSize = 16

    /// The size a PNG's IHDR or a JPEG's frame header says.
    static func size(_ data: Data) -> (Int, Int)? {
        let b = [UInt8](data)
        func big(_ at: Int, _ count: Int) -> Int { b[at..<at + count].reduce(0) { $0 << 8 | Int($1) } }
        if b.count > 24, b.starts(with: [0x89, 0x50, 0x4E, 0x47]) { return (big(16, 4), big(20, 4)) }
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

@_silgen_name("swift_allocObject")
private func allocateObject(_ type: UnsafeRawPointer, _ size: Int, _ alignmentMask: Int) -> UnsafeRawPointer

// MARK: - Colours

public func CGColorSpaceCreateDeviceRGB() -> CGColorSpace { CGColorSpace(name: CGColorSpace.sRGB)! }
public func CGColorSpaceCreateDeviceGray() -> CGColorSpace { CGColorSpace(name: CGColorSpace.genericGrayGamma2_2)! }

public struct CGGradientDrawingOptions: OptionSet, Sendable {
    public let rawValue: UInt32
    public init(rawValue: UInt32) { self.rawValue = rawValue }
    public static let drawsBeforeStartLocation = CGGradientDrawingOptions(rawValue: 1), drawsAfterEndLocation = CGGradientDrawingOptions(rawValue: 2)
}

public final class CGGradient: NSObject, @unchecked Sendable {
    let colors: [CGFloat], locations: [CGFloat]
    public init?(colorSpace space: CGColorSpace, colorComponents components: UnsafePointer<CGFloat>, locations: UnsafePointer<CGFloat>?, count: Int) {
        colors = Array(UnsafeBufferPointer(start: components, count: count * (space.numberOfComponents + 1)))
        self.locations = locations.map { Array(UnsafeBufferPointer(start: $0, count: count)) } ?? []
    }
    public init?(colorsSpace space: CGColorSpace?, colors: CFArray, locations: UnsafePointer<CGFloat>?) {
        self.colors = []; self.locations = locations.map { Array(UnsafeBufferPointer(start: $0, count: colors.count)) } ?? []
    }
}

public final class CGFont: NSObject, @unchecked Sendable {
    public init?(_ provider: CGDataProvider) { return nil }
    public init?(_ name: CFString) { return nil }
    public var postScriptName: CFString? { nil }
    public var fullName: CFString? { nil }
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
    public convenience init?(data: UnsafeMutableRawPointer?, width: Int, height: Int, bitsPerComponent: Int, bytesPerRow: Int, space: CGColorSpace, bitmapInfo: UInt32) { return nil }
    public convenience init?(_ url: CFURL, mediaBox: UnsafePointer<CGRect>?, _ auxiliaryInfo: CFDictionary?) { return nil }
    public convenience init?(consumer: CGDataConsumer, mediaBox: UnsafePointer<CGRect>?, _ auxiliaryInfo: CFDictionary?) { return nil }
    public var data: UnsafeMutableRawPointer? { nil }
    public var width: Int { 0 }
    public var height: Int { 0 }
    public var bitsPerComponent: Int { 0 }
    public var bitsPerPixel: Int { 0 }
    public var bytesPerRow: Int { 0 }
    public var colorSpace: CGColorSpace? { nil }
    public var alphaInfo: CGImageAlphaInfo { .none }
    public var bitmapInfo: CGBitmapInfo { [] }
    public var interpolationQuality: CGInterpolationQuality { get { .default } set {} }
    public var textMatrix: CGAffineTransform { get { .identity } set {} }
    public var textPosition: CGPoint { get { .zero } set {} }
    public var path: CGPath? { nil }
    public var isPathEmpty: Bool { true }
    public var currentPointOfPath: CGPoint { .zero }
    public var boundingBoxOfPath: CGRect { .null }
    public func makeImage() -> CGImage? { nil }

    public func saveGState() {}
    public func restoreGState() {}
    public func scaleBy(x sx: CGFloat, y sy: CGFloat) {}
    public func rotate(by angle: CGFloat) {}
    public func concatenate(_ transform: CGAffineTransform) {}
    public func beginTransparencyLayer(auxiliaryInfo: CFDictionary?) {}
    public func beginTransparencyLayer(in rect: CGRect, auxiliaryInfo: CFDictionary?) {}
    public func endTransparencyLayer() {}
    public func flush() {}
    public func synchronize() {}
    public func beginPDFPage(_ pageInfo: CFDictionary?) {}
    public func endPDFPage() {}
    public func closePDF() {}

    public func setLineWidth(_ width: CGFloat) {}
    public func setLineCap(_ cap: CGLineCap) {}
    public func setLineJoin(_ join: CGLineJoin) {}
    public func setMiterLimit(_ limit: CGFloat) {}
    public func setLineDash(phase: CGFloat, lengths: [CGFloat]) {}
    public func setFlatness(_ flatness: CGFloat) {}
    public func setAlpha(_ alpha: CGFloat) {}
    public func setFillColor(_ color: CGColor) {}
    public func setStrokeColor(_ color: CGColor) {}
    public func setFillColor(_ components: UnsafePointer<CGFloat>) {}
    public func setStrokeColor(_ components: UnsafePointer<CGFloat>) {}
    public func setFillColor(gray: CGFloat, alpha: CGFloat) {}
    public func setStrokeColor(gray: CGFloat, alpha: CGFloat) {}
    public func setFillColor(red: CGFloat, green: CGFloat, blue: CGFloat, alpha: CGFloat) {}
    public func setStrokeColor(red: CGFloat, green: CGFloat, blue: CGFloat, alpha: CGFloat) {}
    public func setFillColorSpace(_ space: CGColorSpace) {}
    public func setStrokeColorSpace(_ space: CGColorSpace) {}
    public func setRenderingIntent(_ intent: CGColorRenderingIntent) {}
    public func setShadow(offset: CGSize, blur: CGFloat) {}
    public func setShadow(offset: CGSize, blur: CGFloat, color: CGColor?) {}
    public func setShouldAntialias(_ shouldAntialias: Bool) {}
    public func setAllowsAntialiasing(_ allowsAntialiasing: Bool) {}
    public func setShouldSmoothFonts(_ shouldSmoothFonts: Bool) {}
    public func setTextDrawingMode(_ mode: CGTextDrawingMode) {}
    public func setCharacterSpacing(_ spacing: CGFloat) {}
    public func setFont(_ font: CGFont) {}
    public func setFontSize(_ size: CGFloat) {}
    public func showGlyphs(_ glyphs: [CGGlyph], at positions: [CGPoint]) {}

    public func beginPath() {}
    public func closePath() {}
    public func move(to point: CGPoint) {}
    public func addLine(to point: CGPoint) {}
    public func addCurve(to end: CGPoint, control1: CGPoint, control2: CGPoint) {}
    public func addQuadCurve(to end: CGPoint, control: CGPoint) {}
    public func addRect(_ rect: CGRect) {}
    public func addRects(_ rects: [CGRect]) {}
    public func addLines(between points: [CGPoint]) {}
    public func addEllipse(in rect: CGRect) {}
    public func addArc(center: CGPoint, radius: CGFloat, startAngle: CGFloat, endAngle: CGFloat, clockwise: Bool) {}
    public func addArc(tangent1End: CGPoint, tangent2End: CGPoint, radius: CGFloat) {}
    public func addPath(_ path: CGPath) {}
    public func replacePathWithStrokedPath() {}

    public func drawPath(using mode: CGPathDrawingMode) {}
    public func fillPath(using rule: CGPathFillRule = .winding) {}
    public func strokePath() {}
    public func fill(_ rect: CGRect) {}
    public func fill(_ rects: [CGRect]) {}
    public func stroke(_ rect: CGRect) {}
    public func stroke(_ rect: CGRect, width: CGFloat) {}
    public func clear(_ rect: CGRect) {}
    public func fillEllipse(in rect: CGRect) {}
    public func strokeEllipse(in rect: CGRect) {}
    public func strokeLineSegments(between points: [CGPoint]) {}
    public func clip(using rule: CGPathFillRule = .winding) {}
    public func clip(to rect: CGRect) {}
    public func clip(to rects: [CGRect]) {}
    public func clip(to rect: CGRect, mask: CGImage) {}
    public func resetClip() {}
    public func draw(_ image: CGImage, in rect: CGRect, byTiling: Bool = false) {}
    public func draw(_ layer: CGLayer, in rect: CGRect) {}
    public func draw(_ layer: CGLayer, at point: CGPoint) {}
    public func drawLinearGradient(_ gradient: CGGradient, start startPoint: CGPoint, end endPoint: CGPoint, options: CGGradientDrawingOptions) {}
    public func drawRadialGradient(_ gradient: CGGradient, startCenter: CGPoint, startRadius: CGFloat, endCenter: CGPoint, endRadius: CGFloat, options: CGGradientDrawingOptions) {}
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
