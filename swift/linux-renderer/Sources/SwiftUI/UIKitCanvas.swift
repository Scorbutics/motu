// What a UIKit view draws (draw(_:), its layers), in a Canvas where the view is; and what UIKit asks the
// engine for: how large a string is in a font, and which colour a name is. A VIEW DRAWS WHEN SWIFTUI
// UPDATES IT: setNeedsDisplay() by itself (a timer, a display link) draws nothing new.
import Foundation
import OpenSwiftUI
@_spi(Headless) import OpenSwiftUICore
import MotuCoreGraphics
import MotuQuartzCore
import UIKit

/// The renderer's part in an image an app draws: a view painted into a PNG, in a page of a size (points), so many pixels
/// to a point.
public enum UIKitPictures {
    nonisolated(unsafe) public static var paint: ((_ view: AnyView, _ size: CGSize, _ scale: CGFloat, _ opaque: Bool) -> Data?)?
}

public struct UIKitCanvas: View {
    let view: UIView
    let updates: Int

    /// Whether it may draw something itself: a class of the app's (UIKit's own are drawn by what they
    /// hold), or layers added to its own.
    static func draws(_ view: UIView) -> Bool {
        !String(reflecting: type(of: view)).hasPrefix("UIKit.") || view.layer.motuHasContent
    }

    public var body: some View {
        let updates = updates
        return Canvas { context, size in
            _ = updates
            guard size.width > 0, size.height > 0 else { return }
            let drawings = MainActor.assumeIsolated { UIKitDrawing.drawings(of: view) }
            for drawing in drawings { Self.draw(drawing, in: context) }
        }
        // What it clears is its own drawing, not what is behind the view.
        .compositingGroup()
    }

    // MARK: Drawing

    static func draw(_ drawing: CGDrawing, in context: GraphicsContext) {
        guard drawing.alpha > 0 else { return }
        var c = context
        c.blendMode = GraphicsContext.BlendMode(rawValue: drawing.blendMode.rawValue)
        for clip in drawing.clips { c.clip(to: path(clip.path), style: FillStyle(eoFill: clip.evenOdd)) }
        c.opacity *= Double(drawing.alpha)
        switch drawing.what {
        case let .fill(p, evenOdd, paint): c.fill(path(p), with: shading(paint), style: FillStyle(eoFill: evenOdd))
        case let .stroke(p, s, paint):
            c.stroke(path(p), with: shading(paint), style: StrokeStyle(lineWidth: s.width, lineCap: s.cap, lineJoin: s.join, miterLimit: s.miter, dash: s.dash, dashPhase: s.phase))
        case let .group(inside):
            c.concatenate(drawing.transform)
            for drawing in inside { draw(drawing, in: c) }
        case let .image(image, rect):
            c.concatenate(drawing.transform)
            if let file = BitmapFile.of(image) { c.draw(Image(file.name).resizable(), in: rect) }
        case let .other(thing, rect):
            c.concatenate(drawing.transform)
            if let string = thing as? UIKitString { draw(string.string, in: rect, wraps: string.wraps, c) }
            else if let string = thing as? NSAttributedString { draw(string, in: rect, wraps: true, c) }
            else if let image = thing as? UIImage, UIKitImages.name(of: image) != nil { c.draw(Image(uiImage: image).resizable(), in: rect) }
        }
    }

    private static func path(_ path: CGPath) -> Path {
        Path { p in
            for element in path.elements {
                switch element {
                case let .moveToPoint(a): p.move(to: a)
                case let .addLineToPoint(a): p.addLine(to: a)
                case let .addQuadCurveToPoint(c, a): p.addQuadCurve(to: a, control: c)
                case let .addCurveToPoint(c, d, a): p.addCurve(to: a, control1: c, control2: d)
                case .closeSubpath: p.closeSubpath()
                }
            }
        }
    }

    private static func color(_ c: ArraySlice<CGFloat>) -> Color {
        let c = Array(c)
        return Color(.sRGB, red: Double(c[0]), green: Double(c[1]), blue: Double(c[2]), opacity: Double(c[3]))
    }
    private static func shading(_ paint: CGPaint) -> GraphicsContext.Shading {
        func stops(_ g: CGGradient) -> Gradient {
            let count = g.colors.count / 4
            var stops: [Gradient.Stop] = []
            for i in 0 ..< count {
                let even: CGFloat = CGFloat(i) / CGFloat(max(1, count - 1))
                let at: CGFloat = i < g.locations.count ? g.locations[i] : even
                stops.append(Gradient.Stop(color: color(g.colors[(i * 4) ..< (i * 4 + 4)]), location: at))
            }
            return Gradient(stops: stops)
        }
        return switch paint {
        case let .color(c): .color(color(c[...]))
        case let .linear(g, a, b): .linearGradient(stops(g), startPoint: a, endPoint: b)
        case let .radial(g, _, from, center, to): .radialGradient(stops(g), center: center, startRadius: from, endRadius: to)
        }
    }

    /// Set from the rectangle's top, at the side its paragraph says; on one line when it does not wrap.
    private static func draw(_ string: NSAttributedString, in rect: CGRect, wraps: Bool, _ context: GraphicsContext) {
        let text = Self.text(string), free = CGFloat.greatestFiniteMagnitude
        let size = _HeadlessText.size(of: text, in: wraps && rect.width > 0 ? CGSize(width: rect.width, height: free) : CGSize(width: free, height: free))
        let slack = wraps ? rect.width - size.width : 0
        let first = string.length > 0 ? string.attributes(at: 0, effectiveRange: nil) : [:]
        let side: CGFloat = switch (first[.paragraphStyle] as? NSParagraphStyle)?.alignment {
        case .center: 0.5
        case .right: 1
        default: (first[.motuAlignment] as? Int).map { CGFloat($0) / 2 } ?? 0
        }
        context.draw(text, in: CGRect(x: rect.minX + max(0, slack) * side, y: rect.minY, width: size.width, height: size.height))
    }

    // MARK: Strings and colours

    static func font(_ face: MotuFontFace) -> Font {
        var font: Font
        if let name = face.name, !name.hasPrefix(".") { font = .custom(name, fixedSize: face.size) }
        else {
            let weights: [Font.Weight] = [.ultraLight, .thin, .light, .regular, .medium, .semibold, .bold, .heavy, .black]
            font = .system(size: face.size, weight: weights[max(0, min(8, face.weight - 1))], design: face.monospaced ? .monospaced : .default)
        }
        if face.italic { font = font.italic() }
        return face.monospacedDigit ? font.monospacedDigit() : font
    }

    /// Each run in its font and colour; Helvetica 12 in black is UIKit's default, drawn in the system's font.
    static func text(_ string: NSAttributedString) -> Text {
        var all = Text(verbatim: "")
        string.enumerateAttributes(in: NSRange(location: 0, length: string.length)) { attributes, range, _ in
            let face = (attributes[.font] as? any MotuFont)?.motuFace ?? (attributes[.motuFont] as? MotuFontFace) ?? MotuFontFace(name: nil, size: 12)
            var run = Text(verbatim: string.attributedSubstring(from: range).string).font(font(face))
            let color: Color = switch attributes[.foregroundColor] ?? attributes[.motuColor] {
            case let c as UIColor: Color(uiColor: c)
            case let c as CGColor: Self.color(c.motuComponents[...])
            default: .black
            }
            run = run.foregroundColor(color)
            if let kern = (attributes[.kern] as? NSNumber)?.doubleValue ?? (attributes[.kern] as? CGFloat).map({ Double($0) }) { run = run.kerning(CGFloat(kern)) }
            all = all + run
        }
        return all
    }

    nonisolated(unsafe) private static var environment = EnvironmentValues()
    nonisolated(unsafe) private static var started = false

    /// Tells UIKit how strings are measured and colours resolved, from the environment views are drawn in.
    public static func start(_ environment: EnvironmentValues?) {
        if let environment { self.environment = environment }
        guard !started else { return }
        started = true
        CGPicture.paint = { drawings, size, scale, opaque in
            UIKitPictures.paint?(AnyView(Canvas { context, _ in for drawing in drawings { draw(drawing, in: context) } }.frame(width: size.width, height: size.height)), size, scale, opaque)
        }
        MotuText.metrics = { face in
            let m = _HeadlessText.metrics(of: font(face))
            return MotuFontMetrics(ascent: m.ascent, descent: m.descent, leading: m.leading, capHeight: m.capHeight, xHeight: face.size * 0.53)
        }
        MotuText.size = { string, proposal in _HeadlessText.size(of: text(string), in: proposal) }
        UIKitDrawing.resolve = { color in
            let c = UIKitColors.color(of: color).resolve(in: self.environment)
            return [c.red, c.green, c.blue, c.opacity].map { CGFloat($0) }
        }
    }
}
