// `import CoreText` (by alias, MotuCoreText: the engine asks `canImport(CoreText)`): fonts and their
// measures, and an attributed string set in a rectangle. Measured and drawn by the engine, as a UILabel's
// text is; glyphs and lines are not given one by one.
import Foundation
@_exported import MotuCoreGraphics
import AppleAdditions
import typealias AppleAdditions.CFString
import typealias AppleAdditions.CFDictionary
import typealias AppleAdditions.CFAttributedString

public final class CTFont: NSObject, MotuFont, @unchecked Sendable {
    public let motuFace: MotuFontFace
    public init(_ face: MotuFontFace) { motuFace = face }
    var metrics: MotuFontMetrics { MotuText.metrics(motuFace) }
}
public final class CTFontDescriptor: NSObject, @unchecked Sendable {
    let name: String?, size: CGFloat
    init(name: String?, size: CGFloat) { self.name = name; self.size = size }
}
public enum CTFontUIFontType: UInt32, Sendable { case none = 0xFFFF_FFFF, user = 0, userFixedPitch, system, emphasizedSystem, smallSystem, smallEmphasizedSystem, label = 10 }

/// 12 points when the size is 0, as documented.
public func CTFontCreateWithName(_ name: CFString, _ size: CGFloat, _ matrix: UnsafePointer<CGAffineTransform>?) -> CTFont { CTFont(MotuFontFace(name: "\(name)", size: size == 0 ? 12 : size)) }
public func CTFontCreateUIFontForLanguage(_ type: CTFontUIFontType, _ size: CGFloat, _ language: CFString?) -> CTFont? {
    CTFont(MotuFontFace(name: nil, size: size == 0 ? 12 : size, weight: type == .emphasizedSystem || type == .smallEmphasizedSystem ? 7 : 4))
}
public func CTFontDescriptorCreateWithNameAndSize(_ name: CFString, _ size: CGFloat) -> CTFontDescriptor { CTFontDescriptor(name: "\(name)", size: size) }
public func CTFontCreateWithFontDescriptor(_ descriptor: CTFontDescriptor, _ size: CGFloat, _ matrix: UnsafePointer<CGAffineTransform>?) -> CTFont {
    CTFont(MotuFontFace(name: descriptor.name, size: size == 0 ? (descriptor.size == 0 ? 12 : descriptor.size) : size))
}
public func CTFontCreateCopyWithAttributes(_ font: CTFont, _ size: CGFloat, _ matrix: UnsafePointer<CGAffineTransform>?, _ attributes: CTFontDescriptor?) -> CTFont {
    var face = font.motuFace; if size != 0 { face.size = size }; if let name = attributes?.name { face.name = name }
    return CTFont(face)
}
public func CTFontGetSize(_ font: CTFont) -> CGFloat { font.motuFace.size }
public func CTFontGetAscent(_ font: CTFont) -> CGFloat { font.metrics.ascent }
public func CTFontGetDescent(_ font: CTFont) -> CGFloat { font.metrics.descent }
public func CTFontGetLeading(_ font: CTFont) -> CGFloat { font.metrics.leading }
public func CTFontGetCapHeight(_ font: CTFont) -> CGFloat { font.metrics.capHeight }
public func CTFontGetXHeight(_ font: CTFont) -> CGFloat { font.metrics.xHeight }
public func CTFontCopyPostScriptName(_ font: CTFont) -> CFString { NSString(string: font.motuFace.name ?? "SFPro-Regular") as CFString }
public func CTFontCopyFullName(_ font: CTFont) -> CFString { CTFontCopyPostScriptName(font) }
public func CTFontCopyFamilyName(_ font: CTFont) -> CFString { NSString(string: font.motuFace.name?.split(separator: "-").first.map(String.init) ?? "SF Pro") as CFString }

public final class CTFramesetter: NSObject, @unchecked Sendable {
    let string: NSAttributedString
    init(_ string: NSAttributedString) { self.string = string }
}
public final class CTFrame: NSObject, @unchecked Sendable {
    let string: NSAttributedString, path: CGPath
    init(_ string: NSAttributedString, _ path: CGPath) { self.string = string; self.path = path }
}
public func CTFramesetterCreateWithAttributedString(_ string: CFAttributedString) -> CTFramesetter { CTFramesetter(string) }
/// A range of length 0 goes to the end of the string.
private func part(_ string: NSAttributedString, _ range: CFRange) -> NSAttributedString {
    let from = max(0, min(range.location, string.length)), length = range.length <= 0 ? string.length - from : min(range.length, string.length - from)
    return from == 0 && length == string.length ? string : string.attributedSubstring(from: NSRange(location: from, length: length))
}
public func CTFramesetterCreateFrame(_ setter: CTFramesetter, _ range: CFRange, _ path: CGPath, _ attributes: CFDictionary?) -> CTFrame { CTFrame(part(setter.string, range), path) }
public func CTFramesetterSuggestFrameSizeWithConstraints(_ setter: CTFramesetter, _ range: CFRange, _ attributes: CFDictionary?, _ constraints: CGSize, _ fits: UnsafeMutablePointer<CFRange>?) -> CGSize {
    fits?.pointee = CFRange(location: 0, length: setter.string.length)
    return MotuText.size(part(setter.string, range), constraints)
}
public func CTFrameGetPath(_ frame: CTFrame) -> CGPath { frame.path }
/// Core Text's y goes up: in a view's context an app turns it over first, and this turns it back.
public func CTFrameDraw(_ frame: CTFrame, _ context: CGContext) {
    let box = frame.path.boundingBoxOfPath
    context.saveGState()
    context.concatenate(CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: box.minY + box.maxY))
    context.motuDraw(frame.string, in: box)
    context.restoreGState()
}
