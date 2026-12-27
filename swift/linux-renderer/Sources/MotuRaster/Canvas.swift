import Foundation

/// A colour, components 0…1, not premultiplied.
public struct RGBA: Equatable, Sendable {
    public var red: Double
    public var green: Double
    public var blue: Double
    public var alpha: Double

    public init(red: Double, green: Double, blue: Double, alpha: Double = 1) {
        self.red = red
        self.green = green
        self.blue = blue
        self.alpha = alpha
    }

    public static let white = RGBA(red: 1, green: 1, blue: 1)
    public static let black = RGBA(red: 0, green: 0, blue: 0)
}

/// What a fill covers.
public enum FillShape: Equatable, Sendable {
    case rect
    case roundedRect(radius: Double)
    case ellipse
}

/// A run of text where the engine set it: its origin is the left end of its baseline, in points.
public struct TextRun: Sendable {
    public var x: Double
    public var baseline: Double
    public var text: String
    public var pointSize: Double
    /// A `Font.Weight` value (0 regular, 0.3 semibold, 0.4 bold…), as the engine resolved it.
    public var weight: Double
    public var italic: Bool
    public var color: RGBA
    /// The font file it is drawn from, when it is not the FontSource's own.
    public var file: String?

    public init(x: Double, baseline: Double, text: String, pointSize: Double, weight: Double, italic: Bool, color: RGBA, file: String? = nil) {
        self.file = file
        self.x = x
        self.baseline = baseline
        self.text = text
        self.pointSize = pointSize
        self.weight = weight
        self.italic = italic
        self.color = color
    }
}

/// An opaque RGB picture of a frame, drawn in points at a display scale. Shapes are antialiased by
/// their coverage of each pixel; text by FreeType.
public final class Canvas {
    public let width: Int
    public let height: Int
    public let scale: Double
    /// RGB, row after row.
    public private(set) var pixels: [UInt8]
    /// How much of each pixel a drawing may cover, while drawing clipped.
    var mask: Mask?
    /// The masks of the clips drawn in so far.
    var masks: [[ClipKey]: Mask] = [:]
    /// When set, told the index (y * width + x) of every pixel a draw blends into, once blended: another
    /// surface (Skia) takes those pixels as MotuRaster left them.
    public var blended: ((Int) -> Void)?

    public init(width: Int, height: Int, scale: Double, background: RGBA = .white) {
        self.width = max(1, width)
        self.height = max(1, height)
        self.scale = scale
        let r = Self.byte(background.red), g = Self.byte(background.green), b = Self.byte(background.blue)
        pixels = [UInt8](repeating: 0, count: self.width * self.height * 3)
        for i in stride(from: 0, to: pixels.count, by: 3) {
            pixels[i] = r
            pixels[i + 1] = g
            pixels[i + 2] = b
        }
    }

    /// The pixel at (x, y), as RGB.
    public func pixel(_ x: Int, _ y: Int) -> (UInt8, UInt8, UInt8) {
        let i = (y * width + x) * 3
        return (pixels[i], pixels[i + 1], pixels[i + 2])
    }

    /// Fills `shape` in the rect (points) with `color`, `opacity` applied on top of its alpha.
    public func fill(_ shape: FillShape, x: Double, y: Double, width w: Double, height h: Double, color: RGBA, opacity: Double = 1) {
        fill(shape, x: x, y: y, width: w, height: h, shading: .solid(color), opacity: opacity)
    }

    /// Fills `shape` in the rect (points) with `shading`, `opacity` applied on top of its alpha.
    public func fill(_ shape: FillShape, x: Double, y: Double, width w: Double, height h: Double, shading: Shading, opacity: Double = 1) {
        let alpha = opacity
        if case let .solid(color) = shading, color.alpha <= 0 { return }
        guard alpha > 0 else { return }
        let scale = self.scale
        Self.cover(shape, x: x, y: y, width: w, height: h, scale: scale, within: (width, height)) { px, py, coverage in
            let a = alpha * coverage
            guard a > 0 else { return }
            let c = shading.color(x: (Double(px) + 0.5) / scale, y: (Double(py) + 0.5) / scale)
            blendPixel(px, py, c, a * c.alpha)
        }
    }

    /// How much of each pixel `shape` covers, in a picture of `within` pixels at `scale`: rects
    /// exactly, rounded rects and ellipses by the distance from the pixel's centre to their edge.
    static func cover(
        _ shape: FillShape, x: Double, y: Double, width w: Double, height h: Double, scale: Double,
        within: (width: Int, height: Int), _ body: (Int, Int, Double) -> Void
    ) {
        guard w > 0, h > 0 else { return }
        let x0 = x * scale, y0 = y * scale, x1 = (x + w) * scale, y1 = (y + h) * scale
        let px0 = max(0, Int(floor(x0))), py0 = max(0, Int(floor(y0)))
        let px1 = min(within.width, Int(ceil(x1))), py1 = min(within.height, Int(ceil(y1)))
        guard px0 < px1, py0 < py1 else { return }
        switch shape {
        case .rect, .roundedRect(radius: 0):
            for py in py0..<py1 {
                let cy = overlap(Double(py), y0, y1)
                for px in px0..<px1 {
                    body(px, py, cy * overlap(Double(px), x0, x1))
                }
            }
        case let .roundedRect(radius):
            let r = min(radius * scale, (x1 - x0) / 2, (y1 - y0) / 2)
            let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, bx = (x1 - x0) / 2, by = (y1 - y0) / 2
            for py in py0..<py1 {
                for px in px0..<px1 {
                    // Signed distance from the pixel's centre to the rounded rect's edge.
                    let qx = abs(Double(px) + 0.5 - cx) - bx + r
                    let qy = abs(Double(py) + 0.5 - cy) - by + r
                    // Off the corners and the edges: whole.
                    if qx <= 0, qy <= 0, r >= 0.5 { body(px, py, 1); continue }
                    let outside = (max(qx, 0) * max(qx, 0) + max(qy, 0) * max(qy, 0)).squareRoot()
                    let d = outside + min(max(qx, qy), 0) - r
                    body(px, py, clamp(0.5 - d))
                }
            }
        case .ellipse:
            let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2
            for py in py0..<py1 {
                for px in px0..<px1 {
                    let nx = (Double(px) + 0.5 - cx) / rx, ny = (Double(py) + 0.5 - cy) / ry
                    let d = ((nx * nx + ny * ny).squareRoot() - 1) * min(rx, ry)
                    body(px, py, clamp(0.5 - d))
                }
            }
        }
    }

    /// Draws a run of text (points), shaped and rasterized from `font`.
    public func text(_ run: TextRun, font: FontSource, opacity: Double = 1) {
        let alpha = run.color.alpha * opacity
        guard alpha > 0, !run.text.isEmpty, let face = font.face(weight: run.weight, italic: run.italic) else { return }
        face.draw(run.text, size: run.pointSize * scale, x: run.x * scale, baseline: run.baseline * scale) { px, py, coverage in
            guard px >= 0, py >= 0, px < width, py < height else { return }
            blendPixel(px, py, run.color, alpha * coverage)
        }
    }

    /// The picture as a PNG file.
    public func png() -> Data {
        PNG.encode(rgb: pixels, width: width, height: height)
    }

    func blendPixel(_ x: Int, _ y: Int, _ c: RGBA, _ a: Double) {
        var a = a
        if let mask { a *= Double(mask.value(x, y)) }
        guard a > 0 else { return }
        a = min(1, a)
        let i = (y * width + x) * 3
        pixels[i] = Self.byte(Double(pixels[i]) / 255 * (1 - a) + c.red * a)
        pixels[i + 1] = Self.byte(Double(pixels[i + 1]) / 255 * (1 - a) + c.green * a)
        pixels[i + 2] = Self.byte(Double(pixels[i + 2]) / 255 * (1 - a) + c.blue * a)
        blended?(y * width + x)
    }

    /// How much of the pixel [p, p+1] lies in [a, b].
    private static func overlap(_ p: Double, _ a: Double, _ b: Double) -> Double {
        max(0, min(p + 1, b) - max(p, a))
    }

    private static func clamp(_ v: Double) -> Double { min(1, max(0, v)) }

    static func byte(_ v: Double) -> UInt8 { UInt8(max(0, min(255, (v * 255).rounded()))) }
}

/// How much of each pixel in a rect a drawing may cover; nothing outside it.
struct Mask {
    let x0: Int
    let y0: Int
    let width: Int
    let height: Int
    var data: [Float]

    init(x0: Int, y0: Int, width: Int, height: Int) {
        self.x0 = x0
        self.y0 = y0
        self.width = width
        self.height = height
        data = [Float](repeating: 0, count: width * height)
    }

    func value(_ x: Int, _ y: Int) -> Float {
        let dx = x - x0, dy = y - y0
        guard dx >= 0, dy >= 0, dx < width, dy < height else { return 0 }
        return data[dy * width + dx]
    }

    mutating func set(_ x: Int, _ y: Int, _ v: Float) {
        let dx = x - x0, dy = y - y0
        guard dx >= 0, dy >= 0, dx < width, dy < height else { return }
        data[dy * width + dx] = v
    }

    /// Covered only where `other` covers too.
    mutating func multiply(by other: Mask) {
        for dy in 0..<height {
            for dx in 0..<width { data[dy * width + dx] *= other.value(x0 + dx, y0 + dy) }
        }
    }
}
