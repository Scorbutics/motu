// UIKit's drawing, beyond its empty values: what a view draws in draw(_:), its fonts and strings, its
// Bézier paths and colours. The context is a recording (MotuCoreGraphics), which SwiftUI's UIKitHosting
// draws where the view is; strings are measured by the engine that draws them (MotuText).
// An image drawn into (UIGraphicsImageRenderer, UIGraphicsBeginImageContext) is painted when it is asked for (CGPicture).
import AppleStubs
import AppleAdditions
import MotuCoreGraphics
import Foundation

public func UIGraphicsPushContext(_ context: CGContext) { UIKitDrawing.contexts.append(context) }
public func UIGraphicsPopContext() { _ = UIKitDrawing.contexts.popLast() }

extension UIFont: MotuFont {
    public var motuFace: MotuFontFace { (_stubValues.stored("UIFont.face") as? MotuFontFace) ?? MotuFontFace(name: nil, size: 17) }
}

/// A string to draw, kept by a recording.
public struct UIKitString {
    public let string: NSAttributedString
    /// Whether it is wrapped in its rectangle, or set on one line from its corner.
    public let wraps: Bool
}

/// An image being drawn into: UIGraphicsBeginImageContext's, or an image renderer's.
struct UIKitImageContext {
    let context = CGContext(), size: CGSize, scale: CGFloat, opaque: Bool

    /// `scale` 0 is the screen's.
    init(bounds: CGRect, scale: CGFloat, opaque: Bool) {
        size = bounds.size; self.scale = scale > 0 ? scale : DeviceScreen.scale; self.opaque = opaque
        CGRecording.begin(context, ctm: CGAffineTransform(translationX: -bounds.minX, y: -bounds.minY))
        context.motuBlack()
        UIKitDrawing.contexts.append(context)
    }
    var image: UIImage? {
        CGPicture.image(CGRecording.drawings(in: context), size: size, scale: scale, opaque: opaque).map { UIImage(cgImage: $0, scale: scale, orientation: .up) }
    }
    func end() {
        UIKitDrawing.contexts.removeAll { $0 === context }
        CGRecording.end(context)
    }
}

extension CGContext {
    /// UIKit draws in black until a colour is set.
    fileprivate func motuBlack() {
        let black: [CGFloat] = [0, 0, 0, 1]
        setFillColor(black); setStrokeColor(black)
    }
}

public enum UIKitDrawing {
    /// The images UIGraphicsBeginImageContext began, the current one last.
    nonisolated(unsafe) private static var images: [UIKitImageContext] = []

    /// What an image renderer's actions draw, or its image so far for its context's `currentImage`.
    private static func rendered(_ renderer: UIGraphicsImageRenderer, _ actions: (UIGraphicsImageRendererContext) -> Void) -> UIImage? {
        let format = renderer._stubValues.stored("UIGraphicsRenderer.format") as? UIGraphicsImageRendererFormat
        let bounds = renderer._stubValues.stored("UIGraphicsRenderer.bounds") as? CGRect ?? .zero
        let drawn = UIKitImageContext(
            bounds: bounds, scale: format?._stubValues.stored("UIGraphicsImageRendererFormat.scale") as? CGFloat ?? 0,
            opaque: format?._stubValues.stored("UIGraphicsImageRendererFormat.opaque") as? Bool ?? false
        )
        defer { drawn.end() }
        let context = UIGraphicsImageRendererContext()
        context._stubValues.set("UIGraphicsRendererContext.cgContext", drawn.context)
        context._stubValues.set("UIGraphicsRendererContext.drawn", drawn)
        if let format { context._stubValues.set("UIGraphicsRendererContext.format", format) }
        actions(context)
        return drawn.image
    }

    /// The contexts UIKit's own functions draw in, the current one last.
    nonisolated(unsafe) static var contexts: [CGContext] = []
    /// Red, green, blue and alpha of a colour by its name: SwiftUI's, which knows the catalogs and the system's.
    nonisolated(unsafe) public static var resolve: (UIColor) -> [CGFloat]? = { _ in nil }

    public static func components(_ color: UIColor) -> [CGFloat] {
        if let c = color._stubValues.stored("UIColor.rgba") as? [Double], c.count == 4 {
            return [c[0], c[1], c[2], (color._stubValues.stored("UIColor.alpha") as? Double) ?? c[3]].map { CGFloat($0) }
        }
        return resolve(color) ?? [0, 0, 0, 0]
    }

    /// What a view draws in its bounds: its own draw(_:), then its layers.
    @MainActor public static func drawings(of view: UIView) -> [CGDrawing] {
        CGRecording.record { context in
            contexts.append(context)
            context.motuBlack()
            context.saveGState()
            view.draw(view.bounds)
            context.restoreGState()
            contexts.removeLast()
            if view.layer.motuHasContent { view.layer._stubValues.set("CALayer.bounds", view.bounds); view.layer.motuRenderContents(in: context) }
        }
    }

    // The text styles at the default size, as the Human Interface Guidelines list them.
    private static let styles: [String: (CGFloat, Int)] = [
        "extraLargeTitle": (36, 7), "extraLargeTitle2": (28, 7), "largeTitle": (34, 4), "title1": (28, 4), "title2": (22, 4), "title3": (20, 4), "headline": (17, 6), "subheadline": (15, 4),
        "body": (17, 4), "callout": (16, 4), "footnote": (13, 4), "caption1": (12, 4), "caption2": (11, 4),
    ]
    private static func font(_ face: MotuFontFace) -> UIFont { let f = UIFont(); f._stubValues.set("UIFont.face", face); return f }
    private static func descriptor(_ face: MotuFontFace) -> UIFontDescriptor { let d = UIFontDescriptor(); d._stubValues.set("UIFontDescriptor.face", face); return d }
    private static func face(_ d: UIFontDescriptor?) -> MotuFontFace { (d?._stubValues.stored("UIFontDescriptor.face") as? MotuFontFace) ?? MotuFontFace(name: nil, size: 17) }
    private static func style(_ name: UIFont.TextStyle?) -> MotuFontFace { let (size, weight) = styles[name?.rawValue ?? "body"] ?? (17, 4); return MotuFontFace(name: nil, size: size, weight: weight) }

    private static func text(_ a: [Any], attributes at: Int? = nil) -> NSAttributedString? {
        if let s = a.first as? NSAttributedString { return s }
        guard let s = a.first as? NSString else { return nil }
        return NSAttributedString(string: "\(s)", attributes: at.flatMap { Arguments.get(a, $0, [NSAttributedString.Key: Any]?.self) } ?? nil)
    }
    private static let unbounded = CGSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)

    static func value(_ name: Substring, _ a: [Any]) -> Any? {
        let size = Arguments.get(a, 0, CGFloat.self) ?? 17
        let font = a.first as? UIFont, d = a.first as? UIFontDescriptor, path = a.first as? UIBezierPath
        switch name {
        case "UIGraphicsGetCurrentContext()": return contexts.last
        case "UIGraphicsGetImageFromCurrentImageContext()": return images.last?.image
        case "UIGraphicsImageRenderer.image(actions:)", "UIGraphicsImageRenderer.pngData(actions:)", "UIGraphicsImageRenderer.jpegData(withCompressionQuality:actions:)":
            guard let renderer = a.first as? UIGraphicsImageRenderer, let actions = a.last as? (UIGraphicsImageRendererContext) -> Void, let image = rendered(renderer, actions) else { return nil }
            return name.contains(".image(") ? image : image.pngData()
        case "UIGraphicsImageRendererContext.currentImage": return ((a.first as? UIGraphicsImageRendererContext)?._stubValues.stored("UIGraphicsRendererContext.drawn") as? UIKitImageContext)?.image
        case "UIGraphicsImageRendererFormat.scale": return DeviceScreen.scale
        case "UIColor.cgColor":
            guard let color = a.first as? UIColor else { return nil }
            let c = components(color)
            return CGColor(srgbRed: c[0], green: c[1], blue: c[2], alpha: c[3])
        case "UIColor.getRed(_:green:blue:alpha:)", "UIColor.getHue(_:saturation:brightness:alpha:)":
            guard let color = a.first as? UIColor else { return nil }
            var c = components(color)
            if name.hasPrefix("UIColor.getHue") {
                let high = max(c[0], c[1], c[2]), span = high - min(c[0], c[1], c[2])
                var hue: CGFloat = 0
                if span > 0 { hue = high == c[0] ? (c[1] - c[2]) / span : high == c[1] ? 2 + (c[2] - c[0]) / span : 4 + (c[0] - c[1]) / span }
                c = [(hue < 0 ? hue + 6 : hue) / 6, high > 0 ? span / high : 0, high, c[3]]
            }
            for i in 0 ..< 4 { (Arguments.get(a, i + 1, UnsafeMutablePointer<CGFloat>?.self) ?? nil)?.pointee = c[i] }
            return true

        case "UIFont.systemFont(ofSize:)": return self.font(MotuFontFace(name: nil, size: size))
        case "UIFont.boldSystemFont(ofSize:)": return self.font(MotuFontFace(name: nil, size: size, weight: 7))
        case "UIFont.italicSystemFont(ofSize:)": var f = MotuFontFace(name: nil, size: size); f.italic = true; return self.font(f)
        case "UIFont.systemFont(ofSize:weight:)", "UIFont.systemFont(ofSize:weight:width:)", "UIFont.monospacedDigitSystemFont(ofSize:weight:)", "UIFont.monospacedSystemFont(ofSize:weight:)":
            var f = MotuFontFace(name: nil, size: size, weight: Int(Arguments.get(a, 1, UIFont.Weight.self)?.rawValue ?? 4))
            f.monospaced = name.contains("monospacedSystem"); f.monospacedDigit = name.contains("monospacedDigit")
            return self.font(f)
        case "UIFont.preferredFont(forTextStyle:)", "UIFont.preferredFont(forTextStyle:compatibleWith:)": return self.font(style(Arguments.get(a, 0)))
        case "UIFont.systemFontSize": return CGFloat(14)
        case "UIFont.smallSystemFontSize": return CGFloat(12)
        case "UIFont.pointSize": return font?.motuFace.size
        case "UIFont.fontName": return font.map { $0.motuFace.name ?? ".SFUI-Regular" }
        case "UIFont.familyName": return font.map { $0.motuFace.name?.split(separator: "-").first.map(String.init) ?? ".AppleSystemUIFont" }
        case "UIFont.ascender": return font.map { MotuText.metrics($0.motuFace).ascent }
        case "UIFont.descender": return font.map { -MotuText.metrics($0.motuFace).descent }
        case "UIFont.capHeight": return font.map { MotuText.metrics($0.motuFace).capHeight }
        case "UIFont.xHeight": return font.map { MotuText.metrics($0.motuFace).xHeight }
        case "UIFont.leading": return font.map { MotuText.metrics($0.motuFace).leading }
        case "UIFont.lineHeight": return font.map { let m = MotuText.metrics($0.motuFace); return m.ascent + m.descent }
        case "UIFont.withSize(_:)": return font.map { var f = $0.motuFace; f.size = Arguments.get(a, 1) ?? f.size; return self.font(f) }
        case "UIFont.fontDescriptor": return font.map { descriptor($0.motuFace) }
        case "UIFontDescriptor.pointSize": return face(d).size
        case "UIFontDescriptor.preferredFontDescriptor(withTextStyle:)", "UIFontDescriptor.preferredFontDescriptor(withTextStyle:compatibleWith:)": return descriptor(style(Arguments.get(a, 0)))
        case "UIFontDescriptor.withSize(_:)": var f = face(d); f.size = Arguments.get(a, 1) ?? f.size; return descriptor(f)
        case "UIFontDescriptor.withFamily(_:)": var f = face(d); f.name = Arguments.get(a, 1); return descriptor(f)
        case "UIFontDescriptor.withSymbolicTraits(_:)":
            let traits = Arguments.get(a, 1, UIFontDescriptor.SymbolicTraits.self) ?? []
            var f = face(d); f.italic = traits.contains(.traitItalic); f.weight = traits.contains(.traitBold) ? 7 : 4
            return descriptor(f)
        case "UIFontDescriptor.withDesign(_:)", "UIFontDescriptor.addingAttributes(_:)":
            var f = face(d); f.monospaced = Arguments.get(a, 1, UIFontDescriptor.SystemDesign.self) == .monospaced
            return descriptor(f)

        case "NSString.size(withAttributes:)": return text(a, attributes: 1).map { MotuText.size($0, unbounded) }
        case "NSAttributedString.size()": return text(a).map { MotuText.size($0, unbounded) }
        case "NSString.boundingRect(with:options:attributes:context:)", "NSAttributedString.boundingRect(with:options:context:)":
            // One line, unless asked for lines.
            let lines = (Arguments.get(a, 2, NSStringDrawingOptions.self) ?? []).contains(.usesLineFragmentOrigin)
            guard let string = text(a, attributes: 3), let size = Arguments.get(a, 1, CGSize.self) else { return nil }
            return CGRect(origin: .zero, size: MotuText.size(string, lines ? CGSize(width: size.width <= 0 ? unbounded.width : size.width, height: size.height <= 0 ? unbounded.height : size.height) : unbounded))

        case "UIBezierPath.cgPath": return CGPath()
        case "UIBezierPath.lineWidth": return CGFloat(1)
        case "UIBezierPath.miterLimit": return CGFloat(10)
        case "UIBezierPath.isEmpty": return path?.cgPath.isEmpty
        case "UIBezierPath.bounds": return path?.cgPath.boundingBoxOfPath
        case "UIBezierPath.currentPoint": return path?.cgPath.currentPoint
        case "UIBezierPath.contains(_:)": return path.flatMap { p in Arguments.get(a, 1, CGPoint.self).map { p.cgPath.contains($0, using: p.usesEvenOddFillRule ? .evenOdd : .winding) } }
        default: return nil
        }
    }

    private static func draw(_ string: NSAttributedString?, in rect: CGRect, wraps: Bool = true) {
        if let string, let context = contexts.last { context.motuDraw(UIKitString(string: string, wraps: wraps), in: rect) }
    }

    static func call(_ name: Substring, _ a: [Any]) {
        let context = contexts.last, path = a.first as? UIBezierPath, color = a.first as? UIColor
        let point = Arguments.get(a, 1, CGPoint.self) ?? .zero, rect = Arguments.get(a, 1, CGRect.self) ?? .zero
        func start(_ made: CGPath) { path?._stubValues.set("UIBezierPath.cgPath", made) }
        /// The path is changed, not one shared with whoever asked for it.
        func change(_ body: (CGPath) -> Void) { if let path { let p = path.cgPath.copy()!; body(p); start(p) } }
        switch name {
        case "UIColor.set()": color.map { context?.setFillColor($0.cgColor); context?.setStrokeColor($0.cgColor) }
        case "UIColor.setFill()": color.map { context?.setFillColor($0.cgColor) }
        case "UIColor.setStroke()": color.map { context?.setStrokeColor($0.cgColor) }
        case "UIColor.init(cgColor:)":
            if let color, let c = Arguments.get(a, 1, CGColor.self) { color._stubValues.set("UIColor.rgba", c.motuComponents.map { Double($0) }) }
        case "UIGraphicsBeginImageContext(_:)", "UIGraphicsBeginImageContextWithOptions(_:_:_:)":
            // The older one's pixels are points.
            images.append(UIKitImageContext(bounds: CGRect(origin: .zero, size: Arguments.get(a, 0) ?? .zero), scale: Arguments.get(a, 2) ?? (a.count > 1 ? 0 : 1), opaque: Arguments.get(a, 1) ?? false))
        case "UIGraphicsEndImageContext()": images.popLast()?.end()
        case "UIGraphicsImageRenderer.init(size:)", "UIGraphicsImageRenderer.init(size:format:)":
            (a.first as? UIGraphicsImageRenderer)?._stubValues.set("UIGraphicsRenderer.bounds", CGRect(origin: .zero, size: Arguments.get(a, 1) ?? .zero))
            if let format = Arguments.get(a, 2, UIGraphicsImageRendererFormat.self) { (a.first as? UIGraphicsImageRenderer)?._stubValues.set("UIGraphicsRenderer.format", format) }
        case "UIGraphicsRenderer.init(bounds:)", "UIGraphicsRenderer.init(bounds:format:)", "UIGraphicsImageRenderer.init(bounds:format:)", "UIGraphicsImageRenderer.init(bounds:)":
            (a.first as? UIGraphicsRenderer)?._stubValues.set("UIGraphicsRenderer.bounds", rect)
            if let format = Arguments.get(a, 2, UIGraphicsRendererFormat.self) { (a.first as? UIGraphicsRenderer)?._stubValues.set("UIGraphicsRenderer.format", format) }
        case "UIGraphicsRendererContext.fill(_:)", "UIGraphicsRendererContext.fill(_:blendMode:)", "UIGraphicsRendererContext.stroke(_:)", "UIGraphicsRendererContext.stroke(_:blendMode:)", "UIGraphicsRendererContext.clip(to:)":
            guard let drawn = (a.first as? UIGraphicsRendererContext)?.cgContext else { return }
            if name.contains(".clip") { drawn.clip(to: rect); return }
            drawn.saveGState()
            if let mode = Arguments.get(a, 2, CGBlendMode.self) { drawn.setBlendMode(mode) }
            if name.contains(".fill") { drawn.fill(rect) } else { drawn.stroke(rect) }
            drawn.restoreGState()
        case "UIRectFill(_:)": context?.fill(Arguments.get(a, 0, CGRect.self) ?? .zero)

        case "UIFont.init(name:size:)":
            (a.first as? UIFont)?._stubValues.set("UIFont.face", MotuFontFace(name: Arguments.get(a, 1), size: Arguments.get(a, 2) ?? 17))
        case "UIFont.init(descriptor:size:)":
            // A size of 0 keeps the descriptor's.
            var f = face(Arguments.get(a, 1)); let size = Arguments.get(a, 2, CGFloat.self) ?? 0
            if size > 0 { f.size = size }
            (a.first as? UIFont)?._stubValues.set("UIFont.face", f)
        case "UIFontDescriptor.init(name:size:)":
            (a.first as? UIFontDescriptor)?._stubValues.set("UIFontDescriptor.face", MotuFontFace(name: Arguments.get(a, 1), size: Arguments.get(a, 2) ?? 17))

        case "NSString.draw(at:withAttributes:)": draw(text(a, attributes: 2), in: CGRect(origin: point, size: .zero), wraps: false)
        case "NSString.draw(in:withAttributes:)": draw(text(a, attributes: 2), in: rect)
        case "NSString.draw(with:options:attributes:context:)": draw(text(a, attributes: 3), in: rect)
        case "NSAttributedString.draw(at:)": draw(text(a), in: CGRect(origin: point, size: .zero), wraps: false)
        case "NSAttributedString.draw(in:)", "NSAttributedString.draw(with:options:context:)": draw(text(a), in: rect)
        case "UIImage.draw(in:)", "UIImage.draw(in:blendMode:alpha:)": if let image = a.first as? UIImage { context?.motuDraw(image, in: rect) }
        case "UIImage.draw(at:)", "UIImage.draw(at:blendMode:alpha:)": if let image = a.first as? UIImage { context?.motuDraw(image, in: CGRect(origin: point, size: image.size)) }

        case "UIBezierPath.init(rect:)": start(CGPath(rect: rect, transform: nil))
        case "UIBezierPath.init(ovalIn:)": start(CGPath(ellipseIn: rect, transform: nil))
        case "UIBezierPath.init(roundedRect:cornerRadius:)":
            let r = min(Arguments.get(a, 2, CGFloat.self) ?? 0, rect.width / 2, rect.height / 2)
            start(CGPath(roundedRect: rect, cornerWidth: r, cornerHeight: r, transform: nil))
        case "UIBezierPath.init(roundedRect:byRoundingCorners:cornerRadii:)":
            let corners = Arguments.get(a, 2, UIRectCorner.self) ?? [], r = min((Arguments.get(a, 3, CGSize.self) ?? .zero).width, rect.width / 2, rect.height / 2)
            func at(_ c: UIRectCorner) -> CGFloat { corners.contains(c) || corners.contains(.allCorners) ? r : 0 }
            let p = CGPath(), tl = CGPoint(x: rect.minX, y: rect.minY), tr = CGPoint(x: rect.maxX, y: rect.minY), br = CGPoint(x: rect.maxX, y: rect.maxY), bl = CGPoint(x: rect.minX, y: rect.maxY)
            p.move(to: CGPoint(x: tl.x + at(.topLeft), y: tl.y))
            p.addArc(tangent1End: tr, tangent2End: br, radius: at(.topRight)); p.addArc(tangent1End: br, tangent2End: bl, radius: at(.bottomRight))
            p.addArc(tangent1End: bl, tangent2End: tl, radius: at(.bottomLeft)); p.addArc(tangent1End: tl, tangent2End: tr, radius: at(.topLeft))
            p.closeSubpath(); start(p)
        case "UIBezierPath.init(arcCenter:radius:startAngle:endAngle:clockwise:)":
            // UIKit's clockwise is as seen on the screen, whose y goes down: Core Graphics' other way.
            let p = CGPath(); p.addArc(center: point, radius: Arguments.get(a, 2) ?? 0, startAngle: Arguments.get(a, 3) ?? 0, endAngle: Arguments.get(a, 4) ?? 0, clockwise: !(Arguments.get(a, 5) ?? true)); start(p)
        case "UIBezierPath.move(to:)": change { $0.move(to: point) }
        case "UIBezierPath.addLine(to:)": change { $0.addLine(to: point) }
        case "UIBezierPath.addCurve(to:controlPoint1:controlPoint2:)": change { $0.addCurve(to: point, control1: Arguments.get(a, 2) ?? point, control2: Arguments.get(a, 3) ?? point) }
        case "UIBezierPath.addQuadCurve(to:controlPoint:)": change { $0.addQuadCurve(to: point, control: Arguments.get(a, 2) ?? point) }
        case "UIBezierPath.close()": change { $0.closeSubpath() }
        case "UIBezierPath.append(_:)": if let other = Arguments.get(a, 1, UIBezierPath.self) { change { $0.addPath(other.cgPath) } }
        case "UIBezierPath.apply(_:)": if let path, let t = Arguments.get(a, 1, CGAffineTransform.self) { withUnsafePointer(to: t) { start(path.cgPath.copy(using: $0)!) } }
        case "UIBezierPath.fill()", "UIBezierPath.stroke()", "UIBezierPath.fill(with:alpha:)", "UIBezierPath.stroke(with:alpha:)", "UIBezierPath.addClip()":
            guard let path, let context else { return }
            if !name.hasSuffix("addClip()") { context.saveGState() }
            context.beginPath(); context.addPath(path.cgPath)
            if let mode = Arguments.get(a, 1, CGBlendMode.self), let alpha = Arguments.get(a, 2, CGFloat.self) { context.setBlendMode(mode); context.setAlpha(alpha) }
            let rule: CGPathFillRule = path.usesEvenOddFillRule ? .evenOdd : .winding
            if name.hasSuffix("addClip()") { context.clip(using: rule); return }
            if name.contains(".fill(") { context.fillPath(using: rule) } else {
                context.setLineWidth(path.lineWidth); context.setLineCap(path.lineCapStyle); context.setLineJoin(path.lineJoinStyle); context.setMiterLimit(path.miterLimit)
                if let (dash, phase) = path._stubValues.stored("UIBezierPath.dash") as? ([CGFloat], CGFloat) { context.setLineDash(phase: phase, lengths: dash) }
                context.strokePath()
            }
            context.restoreGState()
        case "UIBezierPath.setLineDash(_:count:phase:)":
            let count = Arguments.get(a, 2, Int.self) ?? 0
            if let path { path._stubValues.set("UIBezierPath.dash", (((Arguments.get(a, 1, UnsafePointer<CGFloat>?.self) ?? nil).map { p in (0 ..< count).map { p[$0] } }) ?? [], Arguments.get(a, 3, CGFloat.self) ?? 0)) }
        default: UIKitLayout.call(name, a)
        }
    }
}
