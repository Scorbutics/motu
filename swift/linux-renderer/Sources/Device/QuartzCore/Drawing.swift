// How a tree of layers is drawn: each at its position, about its anchor point, by its transform; its
// background, what it draws itself (draw(in:), a shape, a gradient, an image, a text), then its sublayers.
import AppleStubs
import MotuCoreGraphics
import Foundation

extension CALayer {
    /// Whether there is anything in it to draw beyond the view it belongs to.
    public var motuHasContent: Bool { !(sublayers ?? []).isEmpty || borderWidth > 0 || type(of: self) != CALayer.self }

    /// Draws it in the context of its superlayer.
    public func motuRender(in context: CGContext) {
        guard !isHidden, opacity > 0 else { return }
        context.saveGState()
        defer { context.restoreGState() }
        let box = bounds
        context.concatenate(CGAffineTransform(translationX: position.x, y: position.y))
        context.concatenate(transform.motuAffine)
        context.concatenate(CGAffineTransform(translationX: -anchorPoint.x * box.width - box.minX, y: -anchorPoint.y * box.height - box.minY))
        let group = opacity < 1
        if group { context.setAlpha(CGFloat(opacity)); context.beginTransparencyLayer(auxiliaryInfo: nil) }
        motuRenderContents(in: context)
        if group { context.endTransparencyLayer() }
    }

    /// Draws what is in it, in its own points.
    public func motuRenderContents(in context: CGContext) {
        let box = bounds
        context.saveGState()
        defer { context.restoreGState() }
        display()
        let outline = CGPath(roundedRect: box, cornerWidth: min(cornerRadius, box.width / 2), cornerHeight: min(cornerRadius, box.height / 2), transform: nil)
        // A mask that is shapes: only what is inside them is seen.
        if let mask {
            let shapes = CGRecording.record { mask.motuRender(in: $0) }.motuOutline
            context.beginPath(); context.addPath(shapes); context.clip()
        }
        if masksToBounds { context.beginPath(); context.addPath(outline); context.clip() }
        if let backgroundColor { context.setFillColor(backgroundColor); context.beginPath(); context.addPath(outline); context.fillPath() }
        if let contents, let image = (contents as AnyObject) as? CGImage { context.draw(image, in: box) }
        motuOwnContent(in: context)
        context.saveGState()
        draw(in: context)
        context.restoreGState()
        for child in (sublayers ?? []).enumerated().sorted(by: { ($0.element.zPosition, $0.offset) < ($1.element.zPosition, $1.offset) }) { child.element.motuRender(in: context) }
        if borderWidth > 0, let borderColor {
            let w = borderWidth, r = max(0, cornerRadius - w / 2)
            context.setStrokeColor(borderColor); context.setLineWidth(w)
            context.beginPath(); context.addPath(CGPath(roundedRect: box.insetBy(dx: w / 2, dy: w / 2), cornerWidth: r, cornerHeight: r, transform: nil)); context.strokePath()
        }
    }

    private func motuOwnContent(in context: CGContext) {
        context.saveGState()
        defer { context.restoreGState() }
        if let shape = self as? CAShapeLayer, let path = shape.path, !path.isEmpty {
            if let fill = shape.fillColor {
                context.setFillColor(fill); context.beginPath(); context.addPath(path)
                context.fillPath(using: shape.fillRule == .evenOdd ? .evenOdd : .winding)
            }
            if let stroke = shape.strokeColor, shape.lineWidth > 0 {
                context.setStrokeColor(stroke); context.setLineWidth(shape.lineWidth); context.setMiterLimit(shape.miterLimit)
                context.setLineCap(shape.lineCap == .round ? .round : shape.lineCap == .square ? .square : .butt)
                context.setLineJoin(shape.lineJoin == .round ? .round : shape.lineJoin == .bevel ? .bevel : .miter)
                context.setLineDash(phase: shape.lineDashPhase, lengths: (shape.lineDashPattern ?? []).map { CGFloat($0.doubleValue) })
                context.beginPath(); context.addPath(path.motuPart(from: shape.strokeStart, to: shape.strokeEnd)); context.strokePath()
            }
        } else if let g = self as? CAGradientLayer, let colors = g.colors, !colors.isEmpty {
            let stops = g.locations.map { $0.map { CGFloat($0.doubleValue) } }
            func at(_ p: CGPoint) -> CGPoint { CGPoint(x: bounds.minX + p.x * bounds.width, y: bounds.minY + p.y * bounds.height) }
            let list = NSArray(array: colors.map { ($0 as AnyObject) as? CGColor ?? CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 0) })
            guard let gradient = CGGradient(colorsSpace: nil, colors: list, locations: stops) else { return }
            context.clip(to: bounds)
            let a = at(g.startPoint), b = at(g.endPoint)
            if g.type == .radial { context.drawRadialGradient(gradient, startCenter: a, startRadius: 0, endCenter: a, endRadius: max(abs(b.x - a.x), abs(b.y - a.y)), options: [.drawsAfterEndLocation]) }
            else { context.drawLinearGradient(gradient, start: a, end: b, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]) }
        } else if let text = self as? CATextLayer, let string = text.string {
            var attributes: [NSAttributedString.Key: Any] = [:]
            attributes[.motuFont] = MotuFontFace(name: ((text.font as AnyObject?) as? any MotuFont)?.motuFace.name ?? (text.font as? String), size: text.fontSize)
            attributes[.motuColor] = text.foregroundColor ?? CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1)
            attributes[.motuAlignment] = text.alignmentMode == .center ? 1 : text.alignmentMode == .right ? 2 : 0
            context.motuDraw((string as? NSAttributedString) ?? NSAttributedString(string: "\(string)", attributes: attributes), in: bounds)
        }
    }
}

extension NSAttributedString.Key {
    /// A MotuFontFace, a CGColor, and 0, 1 or 2 (from the start, in the middle, at the end): how a text layer
    /// says what UIKit's keys say, which are not known here.
    public static let motuFont = Self(rawValue: "motuFont"), motuColor = Self(rawValue: "motuColor"), motuAlignment = Self(rawValue: "motuAlignment")
}

extension [CGDrawing] {
    /// Everything filled, as one path.
    var motuOutline: CGPath {
        let all = CGPath()
        for drawing in self {
            switch drawing.what {
            case let .fill(path, _, _): all.addPath(path)
            case let .group(inside): all.addPath(inside.motuOutline, transform: drawing.transform)
            default: break
            }
        }
        return all
    }
}

extension CGPath {
    /// The path from one share of its length to another, its curves as 24 lines each.
    func motuPart(from start: CGFloat, to end: CGFloat) -> CGPath {
        guard start > 0 || end < 1 else { return self }
        var lines: [(CGPoint, CGPoint)] = [], at = CGPoint.zero, first = CGPoint.zero
        func line(_ p: CGPoint) { if p != at { lines.append((at, p)) }; at = p }
        func curve(_ place: (CGFloat) -> CGPoint) { for i in 1 ... 24 { line(place(CGFloat(i) / 24)) } }
        for element in elements {
            switch element {
            case let .moveToPoint(p): at = p; first = p
            case let .addLineToPoint(p): line(p)
            case let .addQuadCurveToPoint(c, e):
                let s = at
                curve { t in let u = 1 - t; return CGPoint(x: u * u * s.x + 2 * u * t * c.x + t * t * e.x, y: u * u * s.y + 2 * u * t * c.y + t * t * e.y) }
            case let .addCurveToPoint(c, k, e):
                let s = at
                curve { t in
                    let u = 1 - t, (a, b, d, f) = (u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t)
                    return CGPoint(x: a * s.x + b * c.x + d * k.x + f * e.x, y: a * s.y + b * c.y + d * k.y + f * e.y)
                }
            case .closeSubpath: line(first)
            }
        }
        let total = lines.reduce(0) { $0 + hypot($1.1.x - $1.0.x, $1.1.y - $1.0.y) }, from = start * total, to = end * total
        let part = CGPath()
        var done: CGFloat = 0, last: CGPoint?
        for (a, b) in lines {
            let length = hypot(b.x - a.x, b.y - a.y), x = max(from, done), y = min(to, done + length)
            if y > x {
                func on(_ l: CGFloat) -> CGPoint { let t = (l - done) / length; return CGPoint(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t) }
                if last != a || x > done { part.move(to: on(x)) }
                part.addLine(to: on(y)); last = y == done + length ? b : nil
            }
            done += length
        }
        return part
    }
}
