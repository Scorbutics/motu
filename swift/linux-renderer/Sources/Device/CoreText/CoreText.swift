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
/// Core Text's y goes up: in a view's context an app turns it over first, and this turns it back.
public func CTFrameDraw(_ frame: CTFrame, _ context: CGContext) {
    let box = frame.path.boundingBoxOfPath
    context.saveGState()
    context.concatenate(CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: box.minY + box.maxY))
    context.motuDraw(frame.visible, in: box)
    context.restoreGState()
}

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
