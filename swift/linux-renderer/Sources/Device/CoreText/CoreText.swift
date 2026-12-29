// `import CoreText` (by alias, MotuCoreText: the engine asks `canImport(CoreText)`): fonts and their
// measures, and an attributed string set in a rectangle. Measured and drawn by the engine, as a UILabel's
// text is; glyphs and lines are not given one by one.
import Foundation
@_exported import MotuCoreGraphics
import AppleAdditions
import typealias AppleAdditions.CFString
import typealias AppleAdditions.CFDictionary
import typealias AppleAdditions.CFAttributedString
import typealias AppleAdditions.CFURL
import typealias AppleAdditions.CFError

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
/// The font by its name: a CGFont here has no glyphs of its own.
public func CTFontCreateWithGraphicsFont(_ graphicsFont: CGFont, _ size: CGFloat, _ matrix: UnsafePointer<CGAffineTransform>?, _ attributes: CTFontDescriptor?) -> CTFont {
    CTFont(MotuFontFace(name: graphicsFont.postScriptName.map { "\($0)" } ?? attributes?.name, size: size == 0 ? 12 : size))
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
    let string: NSAttributedString, path: CGPath, start: Int
    init(_ string: NSAttributedString, _ path: CGPath, from start: Int) { self.string = string; self.path = path; self.start = start }
    /// How much of the string its path has room for, whole lines and whole words.
    lazy var visible: NSAttributedString = {
        let box = path.boundingBoxOfPath, text = string.string as NSString
        func fits(_ length: Int) -> Bool { MotuText.size(string.attributedSubstring(from: NSRange(location: 0, length: length)), CGSize(width: box.width, height: .greatestFiniteMagnitude)).height <= box.height + 0.5 }
        guard string.length > 0, !fits(string.length) else { return string }
        var held = 0, over = string.length
        while over - held > 1 { let half = (held + over) / 2; if fits(half) { held = half } else { over = half } }
        // The beginning of a word may still fit on the last line where all of it does not.
        let space = text.rangeOfCharacter(from: .whitespacesAndNewlines, options: .backwards, range: NSRange(location: 0, length: min(held + 1, text.length)))
        if space.location != NSNotFound { held = min(space.location + 1, text.length) }
        return string.attributedSubstring(from: NSRange(location: 0, length: held))
    }()
}
public func CTFramesetterCreateWithAttributedString(_ string: CFAttributedString) -> CTFramesetter { CTFramesetter(string) }
/// A range of length 0 goes to the end of the string.
private func part(_ string: NSAttributedString, _ range: CFRange) -> NSAttributedString {
    let from = max(0, min(range.location, string.length)), length = range.length <= 0 ? string.length - from : min(range.length, string.length - from)
    return from == 0 && length == string.length ? string : string.attributedSubstring(from: NSRange(location: from, length: length))
}
public func CTFramesetterCreateFrame(_ setter: CTFramesetter, _ range: CFRange, _ path: CGPath, _ attributes: CFDictionary?) -> CTFrame { CTFrame(part(setter.string, range), path, from: max(0, min(range.location, setter.string.length))) }
public func CTFramesetterSuggestFrameSizeWithConstraints(_ setter: CTFramesetter, _ range: CFRange, _ attributes: CFDictionary?, _ constraints: CGSize, _ fits: UnsafeMutablePointer<CFRange>?) -> CGSize {
    fits?.pointee = CFRange(location: 0, length: setter.string.length)
    return MotuText.size(part(setter.string, range), constraints)
}
public func CTFrameGetPath(_ frame: CTFrame) -> CGPath { frame.path }
public func CTFrameGetStringRange(_ frame: CTFrame) -> CFRange { CFRange(location: frame.start, length: frame.string.length) }
public func CTFrameGetVisibleStringRange(_ frame: CTFrame) -> CFRange { CFRange(location: frame.start, length: frame.visible.length) }
extension CTFrame {
    /// Its lines, as its width breaks them, and where each begins in the string it shows.
    var broken: [(line: CTLine, at: Int)] {
        let shown = visible, setter = CTTypesetter(shown), width = Double(path.boundingBoxOfPath.width); var out: [(line: CTLine, at: Int)] = [], at = 0
        while at < shown.length { let n = max(1, CTTypesetterSuggestLineBreak(setter, at, width)); out.append((line: CTTypesetterCreateLine(setter, CFRange(location: at, length: n)), at: at)); at += n }
        return out
    }
}
public func CTFrameGetLines(_ frame: CTFrame) -> NSArray { NSArray(array: frame.broken.map { $0.line }) }
/// Each line's baseline from the bottom of the frame's path, y going up.
public func CTFrameGetLineOrigins(_ frame: CTFrame, _ range: CFRange, _ origins: UnsafeMutablePointer<CGPoint>) {
    let lines = frame.broken, box = frame.path.boundingBoxOfPath; var top = box.height, all: [CGPoint] = []
    for (line, _) in lines { all.append(CGPoint(x: 0, y: top - (line.metrics?.ascent ?? line.size.height))); top -= line.size.height }
    let from = max(0, range.location), count = range.length <= 0 ? all.count - from : min(range.length, all.count - from)
    for i in 0..<max(0, count) { origins[i] = all[from + i] }
}
/// Core Text's y goes up: in a view's context an app turns it over first, and this turns it back.
public func CTFrameDraw(_ frame: CTFrame, _ context: CGContext) {
    let box = frame.path.boundingBoxOfPath
    context.saveGState()
    context.concatenate(CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: box.minY + box.maxY))
    context.motuDraw(frame.visible, in: box)
    context.restoreGState()
}

// MARK: - One line

public final class CTLine: NSObject, @unchecked Sendable {
    let string: NSAttributedString
    init(_ string: NSAttributedString) { self.string = string }
    var size: CGSize { MotuText.size(string, CGSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)) }
    /// That of its first letter, as a line of one font has it.
    var metrics: MotuFontMetrics? { string.length == 0 ? nil : (string.attribute(NSAttributedString.Key("NSFont"), at: 0, effectiveRange: nil) as? any MotuFont).map { MotuText.metrics($0.motuFace) } }
}
public struct CTLineBoundsOptions: OptionSet, Sendable {
    public let rawValue: UInt
    public init(rawValue: UInt) { self.rawValue = rawValue }
    public static let excludeTypographicLeading = Self(rawValue: 1), excludeTypographicShifts = Self(rawValue: 2), useHangingPunctuation = Self(rawValue: 4), useGlyphPathBounds = Self(rawValue: 8), useOpticalBounds = Self(rawValue: 16)
}
public func CTLineCreateWithAttributedString(_ string: CFAttributedString) -> CTLine { CTLine(string) }
/// The font's box: a glyph's own outline is not given.
public func CTLineGetBoundsWithOptions(_ line: CTLine, _ options: CTLineBoundsOptions) -> CGRect {
    CGRect(x: 0, y: -(line.metrics?.descent ?? 0), width: line.size.width, height: line.metrics.map { $0.ascent + $0.descent } ?? line.size.height)
}
@discardableResult public func CTLineGetTypographicBounds(_ line: CTLine, _ ascent: UnsafeMutablePointer<CGFloat>?, _ descent: UnsafeMutablePointer<CGFloat>?, _ leading: UnsafeMutablePointer<CGFloat>?) -> Double {
    ascent?.pointee = line.metrics?.ascent ?? 0; descent?.pointee = line.metrics?.descent ?? 0; leading?.pointee = line.metrics?.leading ?? 0
    return Double(line.size.width)
}
public func CTLineGetStringRange(_ line: CTLine) -> CFRange { CFRange(location: 0, length: line.string.length) }
/// On the context's text position, y going up as in CTFrameDraw.
public func CTLineDraw(_ line: CTLine, _ context: CGContext) {
    let at = context.textPosition, size = line.size
    context.saveGState()
    context.concatenate(CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: at.x, ty: at.y))
    context.motuDraw(line.string, in: CGRect(x: 0, y: -(line.metrics?.ascent ?? size.height), width: ceil(size.width) + 1, height: size.height))
    context.restoreGState()
}

public final class CTTypesetter: NSObject, @unchecked Sendable {
    let string: NSAttributedString
    init(_ string: NSAttributedString) { self.string = string }
}
public func CTTypesetterCreateWithAttributedString(_ string: CFAttributedString) -> CTTypesetter { CTTypesetter(string) }
/// How many letters from `start` a line that wide holds: whole words, and at least one letter.
public func CTTypesetterSuggestLineBreak(_ typesetter: CTTypesetter, _ start: CFIndex, _ width: Double) -> CFIndex {
    let string = typesetter.string, text = string.string as NSString, rest = text.length - start
    guard rest > 0 else { return 0 }
    let newline = text.rangeOfCharacter(from: .newlines, range: NSRange(location: start, length: rest))
    let most = newline.location == NSNotFound ? rest : newline.location + newline.length - start
    func fits(_ length: Int) -> Bool { CTLine(string.attributedSubstring(from: NSRange(location: start, length: length))).size.width <= width }
    if fits(most) { return most }
    var held = 1, over = most
    while over - held > 1 { let half = (held + over) / 2; if fits(half) { held = half } else { over = half } }
    let space = text.rangeOfCharacter(from: .whitespacesAndNewlines, options: .backwards, range: NSRange(location: start, length: min(held + 1, most)))
    return space.location == NSNotFound ? held : space.location + 1 - start
}
public func CTTypesetterCreateLine(_ typesetter: CTTypesetter, _ range: CFRange) -> CTLine { CTLine(part(typesetter.string, range)) }

// MARK: - An attributed string's keys, which are UIKit's

public let kCTFontAttributeName: CFString = NSString(string: "NSFont"), kCTForegroundColorAttributeName: CFString = NSString(string: "NSColor"), kCTKernAttributeName: CFString = NSString(string: "NSKern")
public let kCTParagraphStyleAttributeName: CFString = NSString(string: "NSParagraphStyle"), kCTUnderlineStyleAttributeName: CFString = NSString(string: "NSUnderline")

// MARK: - Fonts an app registers as it runs

public enum CTFontManagerScope: UInt32, Sendable { case none = 0, process, persistent, session; public static var user: Self { .persistent } }
public let kCTFontManagerErrorDomain: CFString = NSString(string: "com.apple.CoreText.CTFontManagerErrorDomain")
public enum CTFontManagerError: Int, Sendable { case fileNotFound = 101, insufficientPermissions = 102, unrecognizedFormat = 103, invalidFontData = 104, alreadyRegistered = 105, notRegistered = 201, inUse = 202, systemRequired = 203 }

/// The engine's list of the app's own fonts (`OPENSWIFTUI_FONTS`, by file), read whenever a font is asked for by name.
private enum AppFonts {
    static let lock = NSLock()
    static func change(_ url: URL, adding: Bool) -> CTFontManagerError? {
        lock.withLock {
            let path = url.standardizedFileURL.path
            var files = (getenv("OPENSWIFTUI_FONTS").map { String(cString: $0) } ?? "").split(separator: ":").map(String.init)
            let there = files.contains { URL(fileURLWithPath: $0).standardizedFileURL.path == path }
            if adding {
                guard FileManager.default.fileExists(atPath: path) else { return .fileNotFound }
                guard !there else { return .alreadyRegistered }
                files.append(path)
            } else {
                guard there else { return .notRegistered }
                files.removeAll { URL(fileURLWithPath: $0).standardizedFileURL.path == path }
            }
            setenv("OPENSWIFTUI_FONTS", files.joined(separator: ":"), 1)
            return nil
        }
    }
}
private func told(_ problem: CTFontManagerError?, _ error: UnsafeMutablePointer<Unmanaged<CFError>?>?) -> Bool {
    guard let problem else { return true }
    error?.pointee = .passRetained(NSError(domain: "com.apple.CoreText.CTFontManagerErrorDomain", code: problem.rawValue))
    return false
}
@discardableResult public func CTFontManagerRegisterFontsForURL(_ url: CFURL, _ scope: CTFontManagerScope, _ error: UnsafeMutablePointer<Unmanaged<CFError>?>?) -> Bool { told(AppFonts.change(url as URL, adding: true), error) }
@discardableResult public func CTFontManagerUnregisterFontsForURL(_ url: CFURL, _ scope: CTFontManagerScope, _ error: UnsafeMutablePointer<Unmanaged<CFError>?>?) -> Bool { told(AppFonts.change(url as URL, adding: false), error) }

/// A font given as bytes: a file of its own, the engine's list being one of files.
@discardableResult public func CTFontManagerRegisterGraphicsFont(_ font: CGFont, _ error: UnsafeMutablePointer<Unmanaged<CFError>?>?) -> Bool {
    guard let data = font.motuFile else { return told(.invalidFontData, error) }
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("motu-font-\(data.count)-\(data.prefix(4096).reduce(5381) { ($0 &* 33) ^ Int($1) }.magnitude).ttf")
    if !FileManager.default.fileExists(atPath: file.path) { try? data.write(to: file) }
    return told(AppFonts.change(file, adding: true), error)
}
@discardableResult public func CTFontManagerUnregisterGraphicsFont(_ font: CGFont, _ error: UnsafeMutablePointer<Unmanaged<CFError>?>?) -> Bool { true }
public func CTFontManagerRegisterFontURLs(_ urls: NSArray, _ scope: CTFontManagerScope, _ enabled: Bool, _ handler: ((NSArray, Bool) -> Bool)?) {
    var problems: [Any] = []
    for case let url as URL in urls as [AnyObject] { if AppFonts.change(url, adding: true) != nil { problems.append(url) } }
    _ = handler?(NSArray(array: problems), true)
}
public func CTFontManagerUnregisterFontURLs(_ urls: NSArray, _ scope: CTFontManagerScope, _ handler: ((NSArray, Bool) -> Bool)?) {
    for case let url as URL in urls as [AnyObject] { _ = AppFonts.change(url, adding: false) }
    _ = handler?(NSArray(), true)
}
