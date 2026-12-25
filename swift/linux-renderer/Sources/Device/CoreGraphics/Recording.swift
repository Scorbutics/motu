// What a view draws in a CGContext (UIView's draw(_:), CALayer's draw(in:)), kept as a list of drawings for
// SwiftUI's Canvas to draw where the view is (SwiftUI's UIKitHosting). A context made any other way keeps
// nothing. An image drawn into (UIKit's image contexts, a bitmap context) is a recording too, which the renderer paints
// into a file when its image is asked for (CGPicture).
import Foundation
@_exported import OpenCoreGraphicsShims
import AppleAdditions
import typealias AppleAdditions.CFDictionary

public enum CGPaint: @unchecked Sendable {
    /// Red, green, blue, alpha, in sRGB.
    case color([CGFloat])
    case linear(CGGradient, CGPoint, CGPoint)
    case radial(CGGradient, CGPoint, CGFloat, CGPoint, CGFloat)
}

public struct CGStroke: Sendable {
    public var width: CGFloat = 1, cap = CGLineCap.butt, join = CGLineJoin.miter, miter: CGFloat = 10
    public var dash: [CGFloat] = [], phase: CGFloat = 0
    public init() {}
}

/// One thing drawn. Paths are in the view's own points: the context's transform is already applied.
public struct CGDrawing: @unchecked Sendable {
    public enum What {
        case fill(CGPath, evenOdd: Bool, CGPaint)
        case stroke(CGPath, CGStroke, CGPaint)
        case image(CGImage, CGRect)
        /// What another module knows how to draw (UIKit's strings), in a rectangle.
        case other(Any, CGRect)
        /// A group drawn as one: its drawings, then its opacity.
        case group([CGDrawing])
    }
    public var what: What
    /// For an image or a string: from where it was drawn to the view.
    public var transform: CGAffineTransform = .identity
    public var alpha: CGFloat = 1
    public var blendMode: CGBlendMode = .normal
    public var clips: [(path: CGPath, evenOdd: Bool)] = []
    public var shadow: (offset: CGSize, blur: CGFloat, color: [CGFloat])?
    public init(_ what: What) { self.what = what }
}

/// Drawings painted into an image: a file, as every image here is (BitmapFile).
public enum CGPicture {
    /// The renderer's: a PNG of the drawings, in points of a page of a size, so many pixels to a point.
    nonisolated(unsafe) public static var paint: ((_ drawings: [CGDrawing], _ size: CGSize, _ scale: CGFloat, _ opaque: Bool) -> Data?)?
    nonisolated(unsafe) private static var made = 0
    nonisolated(unsafe) private static var files: [Int: [(data: Data, name: String)]] = [:]
    private static let lock = NSLock()

    public static func image(_ drawings: [CGDrawing], size: CGSize, scale: CGFloat, opaque: Bool = false) -> CGImage? {
        guard size.width > 0, size.height > 0, let data = paint?(drawings, size, scale, opaque) else { return nil }
        return image(data, scale: scale)
    }
    /// The image a PNG or a JPEG holds, its scale in the file's name where it has a name for it (`@2x`, `@3x`).
    public static func image(_ data: Data, scale: CGFloat = 1) -> CGImage? {
        // The same picture is the same file: a row that draws its own does at each update.
        let name = lock.withLock { () -> String in
            let known = files[data.hashValue, default: []].first { $0.data == data }?.name
            if let known { return known }
            made += 1
            let name = "motu-picture-\(ProcessInfo.processInfo.processIdentifier)-\(made)"
            // Data hashes its first bytes only: those that begin alike are told apart by all of theirs.
            files[data.hashValue, default: []].append((data, name))
            return name
        }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(name)\([2, 3].contains(scale) ? "@\(Int(scale))x" : "").png")
        guard FileManager.default.fileExists(atPath: file.path) || (try? data.write(to: file)) != nil else { return nil }
        return BitmapFile.image(named: file.path)
    }
}

public final class CGRecording: @unchecked Sendable {
    struct State {
        var ctm = CGAffineTransform.identity, alpha: CGFloat = 1
        var fill: [CGFloat] = [0, 0, 0, 1], stroke: [CGFloat] = [0, 0, 0, 1], style = CGStroke()
        var clips: [(path: CGPath, evenOdd: Bool)] = []
        var shadow: (offset: CGSize, blur: CGFloat, color: [CGFloat])?
        var blendMode = CGBlendMode.normal
    }
    var state = State(), saved: [State] = []
    var path = CGPath(), textPosition = CGPoint.zero, textMatrix = CGAffineTransform.identity
    var quality = CGInterpolationQuality.default
    /// The engine's context moves its own matrix (translateBy is its method): how far it had when last read.
    var seen = CGAffineTransform.identity, blendSeen = CGBlendMode.normal
    var groups: [([CGDrawing], State)] = []
    public var drawings: [CGDrawing] = []

    nonisolated(unsafe) private static var all: [ObjectIdentifier: CGRecording] = [:]
    private static let lock = NSLock()

    static func of(_ context: CGContext) -> CGRecording? {
        guard let r = lock.withLock({ all[ObjectIdentifier(context)] }) else { return nil }
        let moved = context.ctm
        if moved != r.seen {
            r.state.ctm = r.state.ctm.translatedBy(x: moved.tx - r.seen.tx, y: moved.ty - r.seen.ty)
            r.seen = moved
        }
        if context.blendMode != r.blendSeen { r.blendSeen = context.blendMode; r.state.blendMode = context.blendMode }
        return r
    }

    /// What `body` draws in the context it is given.
    public static func record(_ body: (CGContext) -> Void) -> [CGDrawing] {
        let context = CGContext()
        begin(context)
        body(context)
        return end(context)
    }

    /// From here on what is drawn in the context is kept; its matrix starts as `ctm`.
    public static func begin(_ context: CGContext, ctm: CGAffineTransform = .identity, bitmap: (width: Int, height: Int)? = nil) {
        let recording = CGRecording()
        recording.state.ctm = ctm; recording.bitmap = bitmap
        lock.withLock { all[ObjectIdentifier(context)] = recording }
    }
    /// What was drawn in the context so far.
    public static func drawings(in context: CGContext) -> [CGDrawing] { of(context)?.drawings ?? [] }
    @discardableResult
    public static func end(_ context: CGContext) -> [CGDrawing] {
        guard let recording = of(context) else { return [] }
        while !recording.groups.isEmpty { context.endTransparencyLayer() }
        lock.withLock { _ = all.removeValue(forKey: ObjectIdentifier(context)) }
        return recording.drawings
    }
    /// A bitmap context's size, in pixels.
    var bitmap: (width: Int, height: Int)?

    func add(_ what: CGDrawing.What, _ transform: CGAffineTransform = .identity) {
        var d = CGDrawing(what)
        d.transform = transform; d.alpha = state.alpha; d.blendMode = state.blendMode; d.clips = state.clips; d.shadow = state.shadow
        drawings.append(d)
    }

    /// The scale lines are drawn at: the square root of the area a unit square has.
    var scale: CGFloat { abs(state.ctm.a * state.ctm.d - state.ctm.b * state.ctm.c).squareRoot() }
    var strokeStyle: CGStroke {
        var s = state.style
        s.width *= scale; s.phase *= scale; s.dash = s.dash.map { $0 * scale }
        return s
    }
    func placed(_ path: CGPath) -> CGPath { state.ctm.isIdentity ? path.copy()! : withUnsafePointer(to: state.ctm) { path.copy(using: $0)! } }
    func fill(_ path: CGPath, _ rule: CGPathFillRule = .winding) { add(.fill(placed(path), evenOdd: rule == .evenOdd, .color(state.fill))) }
    func stroke(_ path: CGPath) { add(.stroke(placed(path), strokeStyle, .color(state.stroke))) }
}

extension CGColor {
    /// Red, green, blue and alpha.
    public var motuComponents: [CGFloat] {
        let c = components ?? []
        return c.count == 2 ? [c[0], c[0], c[0], c[1]] : c.count >= 4 ? Array(c[0 ..< 4]) : [0, 0, 0, 0]
    }
}

extension CGContext {
    private var r: CGRecording? { CGRecording.of(self) }
    /// Draws what another module knows how to draw, in a rectangle of the context's own points.
    public func motuDraw(_ thing: Any, in rect: CGRect) { r?.add(.other(thing, rect), r!.state.ctm) }
    /// Adds what was drawn in another context, where this one is.
    public func motuDraw(_ drawings: [CGDrawing], alpha: CGFloat = 1) {
        guard let r, !drawings.isEmpty else { return }
        r.state.alpha *= alpha; r.add(.group(drawings), r.state.ctm); if alpha != 0 { r.state.alpha /= alpha }
    }
    /// The matrix of everything done so far (`ctm` has only the moves).
    public var userSpaceToDeviceSpaceTransform: CGAffineTransform { r?.state.ctm ?? .identity }

    public var interpolationQuality: CGInterpolationQuality { get { r?.quality ?? .default } set { r?.quality = newValue } }
    public var textMatrix: CGAffineTransform { get { r?.textMatrix ?? .identity } set { r?.textMatrix = newValue } }
    public var textPosition: CGPoint { get { r?.textPosition ?? .zero } set { r?.textPosition = newValue } }
    public var path: CGPath? { r.flatMap { $0.path.isEmpty ? nil : $0.path.copy() } }
    public var isPathEmpty: Bool { r?.path.isEmpty ?? true }
    public var currentPointOfPath: CGPoint { r?.path.currentPoint ?? .zero }
    public var boundingBoxOfPath: CGRect { r?.path.boundingBoxOfPath ?? .null }

    public func saveGState() { r.map { $0.saved.append($0.state) } }
    public func restoreGState() { r.map { r in r.saved.popLast().map { r.state = $0 } } }
    public func scaleBy(x sx: CGFloat, y sy: CGFloat) { r.map { $0.state.ctm = $0.state.ctm.scaledBy(x: sx, y: sy) } }
    public func rotate(by angle: CGFloat) { r.map { $0.state.ctm = $0.state.ctm.rotated(by: angle) } }
    public func concatenate(_ transform: CGAffineTransform) { r.map { $0.state.ctm = transform.concatenating($0.state.ctm) } }
    public func beginTransparencyLayer(auxiliaryInfo: CFDictionary?) {
        guard let r else { return }
        r.groups.append((r.drawings, r.state)); r.drawings = []; r.state.alpha = 1; r.state.shadow = nil; r.state.blendMode = .normal; r.state.clips = []
    }
    public func beginTransparencyLayer(in rect: CGRect, auxiliaryInfo: CFDictionary?) { beginTransparencyLayer(auxiliaryInfo: auxiliaryInfo) }
    public func endTransparencyLayer() {
        guard let r, let (before, state) = r.groups.popLast() else { return }
        let group = r.drawings
        r.drawings = before; r.state = state
        if !group.isEmpty { r.add(.group(group)) }
    }
    public func flush() {}
    public func synchronize() {}
    public func beginPDFPage(_ pageInfo: CFDictionary?) {}
    public func endPDFPage() {}
    public func closePDF() {}

    public func setLineWidth(_ width: CGFloat) { r?.state.style.width = width }
    public func setLineCap(_ cap: CGLineCap) { r?.state.style.cap = cap }
    public func setLineJoin(_ join: CGLineJoin) { r?.state.style.join = join }
    public func setMiterLimit(_ limit: CGFloat) { r?.state.style.miter = limit }
    public func setLineDash(phase: CGFloat, lengths: [CGFloat]) { r?.state.style.phase = phase; r?.state.style.dash = lengths }
    public func setFlatness(_ flatness: CGFloat) {}
    public func setAlpha(_ alpha: CGFloat) { r?.state.alpha = alpha }
    public func setFillColor(_ color: CGColor) { r?.state.fill = color.motuComponents }
    public func setStrokeColor(_ color: CGColor) { r?.state.stroke = color.motuComponents }
    /// Red, green, blue and alpha: a context of UIKit's is in sRGB.
    public func setFillColor(_ components: UnsafePointer<CGFloat>) { r?.state.fill = (0 ..< 4).map { components[$0] } }
    public func setStrokeColor(_ components: UnsafePointer<CGFloat>) { r?.state.stroke = (0 ..< 4).map { components[$0] } }
    public func setFillColor(gray: CGFloat, alpha: CGFloat) { r?.state.fill = [gray, gray, gray, alpha] }
    public func setStrokeColor(gray: CGFloat, alpha: CGFloat) { r?.state.stroke = [gray, gray, gray, alpha] }
    public func setFillColor(red: CGFloat, green: CGFloat, blue: CGFloat, alpha: CGFloat) { r?.state.fill = [red, green, blue, alpha] }
    public func setStrokeColor(red: CGFloat, green: CGFloat, blue: CGFloat, alpha: CGFloat) { r?.state.stroke = [red, green, blue, alpha] }
    public func setFillColorSpace(_ space: CGColorSpace) {}
    public func setStrokeColorSpace(_ space: CGColorSpace) {}
    public func setRenderingIntent(_ intent: CGColorRenderingIntent) {}
    public func setShadow(offset: CGSize, blur: CGFloat) { r?.state.shadow = (offset, blur, [0, 0, 0, 1.0 / 3]) }
    public func setShadow(offset: CGSize, blur: CGFloat, color: CGColor?) { r?.state.shadow = color.map { (offset, blur, $0.motuComponents) } }
    public func setShouldAntialias(_ shouldAntialias: Bool) {}
    public func setAllowsAntialiasing(_ allowsAntialiasing: Bool) {}
    public func setShouldSmoothFonts(_ shouldSmoothFonts: Bool) {}
    public func setAllowsFontSmoothing(_ allowsFontSmoothing: Bool) {}
    public func setAllowsFontSubpixelPositioning(_ allows: Bool) {}
    public func setAllowsFontSubpixelQuantization(_ allows: Bool) {}
    public func setShouldSubpixelPositionFonts(_ should: Bool) {}
    public func setShouldSubpixelQuantizeFonts(_ should: Bool) {}
    public func setTextDrawingMode(_ mode: CGTextDrawingMode) {}
    public func setCharacterSpacing(_ spacing: CGFloat) {}
    public func setFont(_ font: CGFont) {}
    public func setFontSize(_ size: CGFloat) {}
    /// Glyphs by number are not drawn.
    public func showGlyphs(_ glyphs: [CGGlyph], at positions: [CGPoint]) {}

    public func beginPath() { r?.path = CGPath() }
    public func closePath() { r?.path.closeSubpath() }
    public func move(to point: CGPoint) { r?.path.move(to: point) }
    public func addLine(to point: CGPoint) { r?.path.addLine(to: point) }
    public func addCurve(to end: CGPoint, control1: CGPoint, control2: CGPoint) { r?.path.addCurve(to: end, control1: control1, control2: control2) }
    public func addQuadCurve(to end: CGPoint, control: CGPoint) { r?.path.addQuadCurve(to: end, control: control) }
    public func addRect(_ rect: CGRect) { r?.path.addRect(rect) }
    public func addRects(_ rects: [CGRect]) { rects.forEach(addRect) }
    public func addLines(between points: [CGPoint]) { r?.path.addLines(between: points) }
    public func addEllipse(in rect: CGRect) { r?.path.addEllipse(in: rect) }
    public func addArc(center: CGPoint, radius: CGFloat, startAngle: CGFloat, endAngle: CGFloat, clockwise: Bool) {
        r?.path.addArc(center: center, radius: radius, startAngle: startAngle, endAngle: endAngle, clockwise: clockwise)
    }
    public func addArc(tangent1End: CGPoint, tangent2End: CGPoint, radius: CGFloat) { r?.path.addArc(tangent1End: tangent1End, tangent2End: tangent2End, radius: radius) }
    public func addPath(_ path: CGPath) { r?.path.addPath(path) }
    public func replacePathWithStrokedPath() {}

    // Drawing the context's path uses it up.
    private func taken(_ r: CGRecording) -> CGPath { defer { r.path = CGPath() }; return r.path }
    public func drawPath(using mode: CGPathDrawingMode) {
        guard let r else { return }
        let p = taken(r)
        if mode == .fill || mode == .fillStroke { r.fill(p) }
        if mode == .eoFill || mode == .eoFillStroke { r.fill(p, .evenOdd) }
        if mode == .stroke || mode == .fillStroke || mode == .eoFillStroke { r.stroke(p) }
    }
    public func fillPath(using rule: CGPathFillRule = .winding) { r.map { $0.fill(taken($0), rule) } }
    public func strokePath() { r.map { $0.stroke(taken($0)) } }
    public func fill(_ rect: CGRect) { r?.fill(CGPath(rect: rect, transform: nil)) }
    public func fill(_ rects: [CGRect]) { rects.forEach { fill($0) } }
    public func stroke(_ rect: CGRect) { r?.stroke(CGPath(rect: rect, transform: nil)) }
    public func stroke(_ rect: CGRect, width: CGFloat) { guard let r else { return }; let w = r.state.style.width; r.state.style.width = width; stroke(rect); r.state.style.width = w }
    public func clear(_ rect: CGRect) { guard let r else { return }; let m = r.state.blendMode; r.state.blendMode = .clear; fill(rect); r.state.blendMode = m }
    public func fillEllipse(in rect: CGRect) { r?.fill(CGPath(ellipseIn: rect, transform: nil)) }
    public func strokeEllipse(in rect: CGRect) { r?.stroke(CGPath(ellipseIn: rect, transform: nil)) }
    public func strokeLineSegments(between points: [CGPoint]) {
        guard let r else { return }
        let p = CGPath()
        for i in stride(from: 0, to: points.count - 1, by: 2) { p.move(to: points[i]); p.addLine(to: points[i + 1]) }
        r.stroke(p)
    }
    public func clip(using rule: CGPathFillRule = .winding) { r.map { r in r.state.clips.append((r.placed(taken(r)), rule == .evenOdd)) } }
    public func clip(to rect: CGRect) { r.map { $0.state.clips.append(($0.placed(CGPath(rect: rect, transform: nil)), false)) } }
    public func clip(to rects: [CGRect]) { guard let r else { return }; let p = CGPath(); rects.forEach { p.addRect($0) }; r.state.clips.append((r.placed(p), false)) }
    /// To the rectangle: the mask's pixels are not known.
    public func clip(to rect: CGRect, mask: CGImage) { clip(to: rect) }
    public func resetClip() { r?.state.clips = [] }
    /// Upright where y goes up, as Core Graphics draws it: upside down in UIKit's contexts, unless they are turned over.
    public func draw(_ image: CGImage, in rect: CGRect, byTiling: Bool = false) {
        r.map { $0.add(.image(image, rect), CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: 2 * rect.midY).concatenating($0.state.ctm)) }
    }
    /// A bitmap context's own size, and what is drawn in it so far.
    fileprivate var bitmap: (width: Int, height: Int)? { r?.bitmap }
    public var width: Int { bitmap?.width ?? 0 }
    public var height: Int { bitmap?.height ?? 0 }
    public func makeImage() -> CGImage? {
        bitmap.flatMap { CGPicture.image(CGRecording.drawings(in: self), size: CGSize(width: $0.width, height: $0.height), scale: 1) }
    }
    public func draw(_ layer: CGLayer, in rect: CGRect) {}
    public func draw(_ layer: CGLayer, at point: CGPoint) {}
    // A gradient fills what the clip leaves: a square large enough to be all of any view.
    private var everywhere: CGPath { CGPath(rect: CGRect(x: -1e4, y: -1e4, width: 2e4, height: 2e4), transform: nil) }
    public func drawLinearGradient(_ gradient: CGGradient, start startPoint: CGPoint, end endPoint: CGPoint, options: CGGradientDrawingOptions) {
        r.map { $0.add(.fill(everywhere, evenOdd: false, .linear(gradient, startPoint.applying($0.state.ctm), endPoint.applying($0.state.ctm)))) }
    }
    public func drawRadialGradient(_ gradient: CGGradient, startCenter: CGPoint, startRadius: CGFloat, endCenter: CGPoint, endRadius: CGFloat, options: CGGradientDrawingOptions) {
        guard let r else { return }
        let all = options.contains(.drawsAfterEndLocation) ? everywhere : r.placed(CGPath(ellipseIn: CGRect(x: endCenter.x - endRadius, y: endCenter.y - endRadius, width: endRadius * 2, height: endRadius * 2), transform: nil))
        r.add(.fill(all, evenOdd: false, .radial(gradient, startCenter.applying(r.state.ctm), startRadius * r.scale, endCenter.applying(r.state.ctm), endRadius * r.scale)))
    }
}

// MARK: - Paths, by Core Graphics' other ways to add to one

extension CGPath {
    public var boundingBox: CGRect {
        // Of every point, those that curves are pulled by too.
        let points = elements.flatMap { e -> [CGPoint] in
            switch e {
            case let .moveToPoint(p), let .addLineToPoint(p): [p]
            case let .addQuadCurveToPoint(c, p): [c, p]
            case let .addCurveToPoint(c, d, p): [c, d, p]
            case .closeSubpath: []
            }
        }
        guard let first = points.first else { return .null }
        return points.reduce(CGRect(origin: first, size: .zero)) { $0.union(CGRect(origin: $1, size: .zero)) }
    }
    public func addLines(between points: [CGPoint], transform: CGAffineTransform = .identity) {
        guard let first = points.first else { return }
        move(to: first, transform: transform); points.dropFirst().forEach { addLine(to: $0, transform: transform) }
    }
    public func addRects(_ rects: [CGRect], transform: CGAffineTransform = .identity) { rects.forEach { addRect($0, transform: transform) } }
    public func addPath(_ path: CGPath, transform: CGAffineTransform = .identity) {
        elements += transform.isIdentity ? path.elements : withUnsafePointer(to: transform) { path.copy(using: $0)!.elements }
    }
    public func move(to point: CGPoint, transform t: CGAffineTransform) { move(to: point.applying(t)) }
    public func addLine(to point: CGPoint, transform t: CGAffineTransform) { addLine(to: point.applying(t)) }
    public func addCurve(to end: CGPoint, control1: CGPoint, control2: CGPoint, transform t: CGAffineTransform) {
        addCurve(to: end.applying(t), control1: control1.applying(t), control2: control2.applying(t))
    }
    public func addQuadCurve(to end: CGPoint, control: CGPoint, transform t: CGAffineTransform) { addQuadCurve(to: end.applying(t), control: control.applying(t)) }

    /// An arc from an angle through another, after a line to where it starts when there is a point to draw it
    /// from. As the documentation says, `clockwise` is of a context that is not flipped: UIKit's is, and there
    /// a clockwise arc is drawn the other way.
    public func addArc(center: CGPoint, radius: CGFloat, startAngle: CGFloat, endAngle: CGFloat, clockwise: Bool, transform: CGAffineTransform = .identity) {
        let turn = 2 * CGFloat.pi
        var delta = endAngle - startAngle
        if clockwise { if delta < -turn { delta = -turn }; while delta > 0 { delta -= turn } }
        else { if delta > turn { delta = turn }; while delta < 0 { delta += turn } }
        addRelativeArc(center: center, radius: radius, startAngle: startAngle, delta: delta, transform: transform)
    }
    public func addRelativeArc(center: CGPoint, radius: CGFloat, startAngle: CGFloat, delta: CGFloat, transform: CGAffineTransform = .identity) {
        func at(_ a: CGFloat) -> CGPoint { CGPoint(x: center.x + radius * cos(a), y: center.y + radius * sin(a)) }
        if elements.isEmpty { move(to: at(startAngle), transform: transform) } else { addLine(to: at(startAngle), transform: transform) }
        // A cubic for each quarter turn at most.
        let parts = max(1, Int((abs(delta) / (.pi / 2)).rounded(.up))), step = delta / CGFloat(parts)
        let k = 4 / 3 * tan(step / 4)
        guard delta != 0 else { return }
        for i in 0 ..< parts {
            let a = startAngle + step * CGFloat(i), b = a + step, p = at(a), q = at(b)
            addCurve(to: q, control1: CGPoint(x: p.x - k * radius * sin(a), y: p.y + k * radius * cos(a)),
                     control2: CGPoint(x: q.x + k * radius * sin(b), y: q.y - k * radius * cos(b)), transform: transform)
        }
    }
    /// The arc of a radius that touches the line to the first point and the line from it to the second.
    public func addArc(tangent1End p1: CGPoint, tangent2End p2: CGPoint, radius: CGFloat, transform: CGAffineTransform = .identity) {
        let p0 = transform.isIdentity ? currentPoint : currentPoint.applying(transform.inverted())
        let a = CGVector(dx: p0.x - p1.x, dy: p0.y - p1.y), b = CGVector(dx: p2.x - p1.x, dy: p2.y - p1.y)
        let la = hypot(a.dx, a.dy), lb = hypot(b.dx, b.dy), cross = a.dx * b.dy - a.dy * b.dx
        guard la > 0, lb > 0, abs(cross) > 1e-9 * la * lb, radius > 0 else { return addLine(to: p1, transform: transform) }
        let half = acos(max(-1, min(1, (a.dx * b.dx + a.dy * b.dy) / (la * lb)))) / 2, away = radius / tan(half)
        let start = CGPoint(x: p1.x + a.dx / la * away, y: p1.y + a.dy / la * away), end = CGPoint(x: p1.x + b.dx / lb * away, y: p1.y + b.dy / lb * away)
        let m = CGVector(dx: a.dx / la + b.dx / lb, dy: a.dy / la + b.dy / lb), lm = hypot(m.dx, m.dy), far = radius / sin(half)
        let c = CGPoint(x: p1.x + m.dx / lm * far, y: p1.y + m.dy / lm * far)
        let from = atan2(start.y - c.y, start.x - c.x); var delta = atan2(end.y - c.y, end.x - c.x) - from
        while delta > .pi { delta -= 2 * .pi }; while delta < -.pi { delta += 2 * .pi }
        addRelativeArc(center: c, radius: radius, startAngle: from, delta: delta, transform: transform)
    }
}

extension CGPoint { public func equalTo(_ point: CGPoint) -> Bool { self == point } }
extension CGSize { public func equalTo(_ size: CGSize) -> Bool { self == size } }
extension CGRect { public func equalTo(_ rect: CGRect) -> Bool { self == rect } }

// MARK: - Fonts, and how strings are measured

/// What a font is, whichever framework made it (UIKit's UIFont, Core Text's CTFont).
public struct MotuFontFace: Hashable, Sendable {
    /// The font's name; nil is the system font.
    public var name: String?
    public var size: CGFloat
    /// 1 to 9, ultralight to black; 4 is regular.
    public var weight: Int = 4
    public var italic = false, monospaced = false, monospacedDigit = false
    public init(name: String?, size: CGFloat, weight: Int = 4) { self.name = name; self.size = size; self.weight = weight }
}
public protocol MotuFont { var motuFace: MotuFontFace { get } }

public struct MotuFontMetrics: Sendable {
    /// Above and below the baseline, and between lines, in points; a capital's height, and a small x's.
    public var ascent, descent, leading, capHeight, xHeight: CGFloat
    public init(ascent: CGFloat, descent: CGFloat, leading: CGFloat, capHeight: CGFloat, xHeight: CGFloat) {
        self.ascent = ascent; self.descent = descent; self.leading = leading; self.capHeight = capHeight; self.xHeight = xHeight
    }
}
/// Measured by the engine that draws them, which SwiftUI gives (UIKitHosting); a rule of thumb without it.
public enum MotuText {
    nonisolated(unsafe) public static var metrics: (MotuFontFace) -> MotuFontMetrics = { MotuFontMetrics(ascent: $0.size * 0.95, descent: $0.size * 0.24, leading: 0, capHeight: $0.size * 0.7, xHeight: $0.size * 0.53) }
    nonisolated(unsafe) public static var size: (NSAttributedString, CGSize) -> CGSize = { s, _ in CGSize(width: CGFloat(s.length) * 8, height: 20) }
}
