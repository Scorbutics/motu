import Foundation
import MotuRaster
@_spi(Headless) import OpenSwiftUI

/// A drawing's items on a canvas, in the order they were drawn. What the engine drew but the canvas
/// cannot yet (images, arbitrary paths) is left out of the pixels and listed in `inspect`.
enum Paint {
    static func draw(_ items: [_HeadlessSnapshot.Item], on canvas: MotuRaster.Canvas, fonts: FontSource) {
        for item in items {
            let r = item.rect
            switch item.kind {
            case .fill:
                guard let c = item.color else { continue }
                let shape: FillShape? = switch item.outline {
                case nil, .rect?: .rect
                case .roundedRect?: .roundedRect(radius: Double(item.cornerRadius ?? 0))
                case .ellipse?: .ellipse
                case .path?: nil
                }
                guard let shape else { continue }
                canvas.fill(
                    shape, x: Double(r.minX), y: Double(r.minY), width: Double(r.width), height: Double(r.height),
                    color: rgba(c), opacity: Double(item.opacity)
                )
            case .text:
                for g in item.glyphs ?? [] {
                    canvas.text(
                        TextRun(
                            x: Double(r.minX + g.x), baseline: Double(r.minY + g.baseline), text: g.text,
                            pointSize: Double(g.pointSize), weight: Double(g.weight), italic: g.italic,
                            color: g.color.map(rgba) ?? .black
                        ),
                        font: fonts, opacity: Double(item.opacity)
                    )
                }
            case .image, .other:
                continue
            }
        }
    }

    /// What lies under the frame, in the shape the iOS renderer's layer tree has (class, frame,
    /// children): one child per drawn item.
    static func inspect(_ frame: Frame) -> [String: Any] {
        let children: [[String: Any]] = frame.items.map { item in
            var j: [String: Any] = ["class": item.kind.rawValue, "frame": item.frame.map { Double($0) }]
            if item.opacity != 1 { j["opacity"] = Double(item.opacity) }
            if let c = item.color { j["background"] = hex(c) }
            if let o = item.outline { j["outline"] = o.rawValue }
            if let r = item.cornerRadius, r != 0 { j["cornerRadius"] = Double(r) }
            if let t = item.text { j["text"] = t }
            if item.kind == .image || item.outline == .path { j["drawn"] = false }
            return j
        }
        return [
            "class": "HeadlessSnapshot",
            "frame": [0, 0, Double(frame.size.width), Double(frame.size.height)],
            "children": children,
        ]
    }

    private static func rgba(_ c: _HeadlessSnapshot.RGBA) -> RGBA {
        RGBA(red: Double(c.red), green: Double(c.green), blue: Double(c.blue), alpha: Double(c.alpha))
    }

    private static func hex(_ c: _HeadlessSnapshot.RGBA) -> String {
        "#" + [c.red, c.green, c.blue, c.alpha].map { String(format: "%02x", Int((max(0, min(1, $0)) * 255).rounded())) }.joined()
    }
}

/// The text of a frame, as the lagoon reads a native island: one node per run of text, in the order it
/// was drawn, its bounds in device pixels relative to the slot. In a screen, only the text whose centre
/// lies in the slot's place, so the host's own text (a title) is never read as the island's.
///
/// Not yet what the iOS renderer reads (an accessibility tree): a button is the text of its label,
/// with no role, and is not clickable.
enum Semantics {
    static func read(_ items: [_HeadlessSnapshot.Item], in place: CGRect) -> (text: String, size: [Int], nodes: [[String: Any]]) {
        let px = { (v: CGFloat) in Int((v * Device.scale).rounded()) }
        var nodes: [[String: Any]] = []
        for item in items where item.kind == .text {
            let r = item.rect
            guard let text = item.text, !text.isEmpty, place.contains(CGPoint(x: r.midX, y: r.midY)) else { continue }
            nodes.append([
                "id": nodes.count, "text": text, "role": NSNull(), "clickable": false, "disabled": false,
                "bounds": [px(r.minX - place.minX), px(r.minY - place.minY), px(r.width), px(r.height)],
            ])
        }
        let text = nodes.compactMap { $0["text"] as? String }.joined(separator: "\n")
        return (text, [px(place.width), px(place.height)], nodes)
    }
}
