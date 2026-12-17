import CMotuSkia
import Foundation
import MotuRaster

/// A settled frame drawn by Skia: the same drawing as MotuRaster's `Canvas` (shapes, paths, clips,
/// gradients, shadows, text where the shaper set it), on Skia's CPU raster surface.
///
/// Everything here is something Skia's GPU backends draw too: geometry goes to Skia in points under
/// the surface's scale, shadows are image filters, text is glyph runs. Moving to a GPU surface
/// changes how the surface is made and read back, not the drawing.
public final class SkiaSurface: Surface {
    public let width: Int
    public let height: Int
    public let scale: Double
    /// Whose edges: MotuRaster's coverage (measured against the oracle) or Skia's own antialiasing.
    public let edges: Edges
    private let surface: OpaquePointer
    private let typefaces: Typefaces

    /// How a fill's edges are covered. `measured`: MotuRaster's rule (exact across a row, 16 sub-rows
    /// down it; rounded rects and ellipses by the distance to their edge), which the oracle comparison
    /// was fitted with: Skia composites that coverage, as its GPU backend composites the masks it
    /// rasterizes in software. `native`: Skia's own antialiasing, all in Skia (for a GPU surface in
    /// interactive use, where matching the oracle pixel for pixel matters less than speed).
    public enum Edges: String, Sendable {
        case measured
        case native

        /// `MOTU_SKIA_EDGES`, else `measured`.
        public static var configured: Edges {
            ProcessInfo.processInfo.environment["MOTU_SKIA_EDGES"].flatMap(Edges.init(rawValue:)) ?? .measured
        }
    }

    /// An opaque picture of `width` × `height` device pixels, `scale` of them to a point.
    public init?(width: Int, height: Int, scale: Double, background: RGBA = .white, edges: Edges = .configured, typefaces: Typefaces) {
        self.width = max(1, width)
        self.height = max(1, height)
        self.scale = scale
        self.edges = edges
        self.typefaces = typefaces
        var bg = [Float(background.red), Float(background.green), Float(background.blue), Float(background.alpha)]
        guard let s = motu_sk_surface_raster(Int32(self.width), Int32(self.height), Float(scale), &bg) else { return nil }
        surface = s
    }

    deinit { motu_sk_surface_free(surface) }

    public func fill(_ shape: FillShape, x: Double, y: Double, width w: Double, height h: Double, shading: Shading, opacity: Double) {
        guard w > 0, h > 0 else { return }
        switch shape {
        case .rect, .roundedRect(radius: 0):
            Self.withShading(shading) {
                motu_sk_fill_shape(surface, 0, Float(x), Float(y), Float(w), Float(h), 0, $0, Float(opacity))
            }
        case .roundedRect, .ellipse where edges == .measured:
            fill(Coverage.of(shape, x: x, y: y, width: w, height: h, scale: scale, within: (width, height)), shading: shading, opacity: opacity)
        case let .roundedRect(radius):
            fill(polygons: [Self.roundedRect(x: x, y: y, width: w, height: h, radius: radius, scale: scale)], evenOdd: false, shading: shading, opacity: opacity)
        case .ellipse:
            fill(polygons: [Self.ellipse(x: x, y: y, width: w, height: h, scale: scale)], evenOdd: false, shading: shading, opacity: opacity)
        }
    }

    public func fill(path svg: String, evenOdd: Bool, shading: Shading, opacity: Double) {
        guard opacity > 0 else { return }
        switch edges {
        case .measured: fill(Coverage.of(vector(svg), evenOdd: evenOdd, scale: scale, within: (width, height)), shading: shading, opacity: opacity)
        case .native: fill(polygons: vector(svg).polygons, evenOdd: evenOdd, shading: shading, opacity: opacity)
        }
    }

    private func fill(_ coverage: Coverage?, shading: Shading, opacity: Double) {
        guard opacity > 0, let c = coverage else { return }
        Self.withShading(shading) { shading in
            c.values.withUnsafeBufferPointer {
                motu_sk_fill_coverage(surface, Int32(c.x), Int32(c.y), Int32(c.width), Int32(c.height), $0.baseAddress, shading, Float(opacity))
            }
        }
    }

    public func clipped(to clips: [(svg: String, evenOdd: Bool)], _ draw: () -> Void) {
        guard !clips.isEmpty else { return draw() }
        motu_sk_save(surface)
        for clip in clips {
            switch edges {
            case .measured:
                let c = clipCoverage(clip.svg, evenOdd: clip.evenOdd)
                c.values.withUnsafeBufferPointer {
                    motu_sk_clip_coverage(surface, Int32(c.x), Int32(c.y), Int32(c.width), Int32(c.height), $0.baseAddress)
                }
            case .native:
                Self.withPolygons(vector(clip.svg).polygons) { xy, sizes, count in
                    motu_sk_clip_polygons(surface, xy, sizes, count, clip.evenOdd)
                }
            }
        }
        draw()
        motu_sk_restore(surface)
    }

    /// The path's curves flattened as MotuRaster flattens them (by bend, for this scale): the
    /// flattening is part of what was measured against the oracle, so Skia is handed the same edges.
    private func vector(_ svg: String) -> VectorPath {
        if let p = paths[svg] { return p }
        let p = VectorPath(svg: svg, scale: scale)
        if paths.count > 256 { paths.removeAll() }
        paths[svg] = p
        return p
    }

    private var paths: [String: VectorPath] = [:]

    /// A clip's coverage, kept for the frame: a page's items share a few clips.
    private func clipCoverage(_ svg: String, evenOdd: Bool) -> Coverage {
        let key = "\(evenOdd)|\(svg)"
        if let c = clips[key] { return c }
        let c = Coverage.of(vector(svg), evenOdd: evenOdd, scale: scale, within: (width, height))
            ?? Coverage(x: 0, y: 0, width: 0, height: 0, values: [])
        if clips.count > 64 { clips.removeAll() }
        clips[key] = c
        return c
    }

    private var clips: [String: Coverage] = [:]

    private func fill(polygons: [[VectorPath.Point]], evenOdd: Bool, shading: Shading, opacity: Double) {
        guard opacity > 0, !polygons.isEmpty else { return }
        Self.withShading(shading) { shading in
            Self.withPolygons(polygons) { xy, sizes, count in
                motu_sk_fill_polygons(surface, xy, sizes, count, evenOdd, shading, Float(opacity))
            }
        }
    }

    private static func withPolygons(_ polygons: [[VectorPath.Point]], _ body: (UnsafePointer<Float>, UnsafePointer<Int32>, Int32) -> Void) {
        let xy = polygons.flatMap { $0.flatMap { [Float($0.x), Float($0.y)] } }
        let sizes = polygons.map { Int32($0.count) }
        xy.withUnsafeBufferPointer { x in sizes.withUnsafeBufferPointer { n in
            if let xb = x.baseAddress, let nb = n.baseAddress { body(xb, nb, Int32(sizes.count)) }
        } }
    }

    /// Segments for an arc of `radius` points turning `angle`, each within 0.05 device pixel of it.
    private static func segments(radius: Double, angle: Double, scale: Double) -> Int {
        let r = radius * scale
        guard r > 0.05 else { return 1 }
        let step = 2 * acos(max(-1, 1 - 0.05 / r))
        return max(1, Int(ceil(angle / step)))
    }

    static func roundedRect(x: Double, y: Double, width w: Double, height h: Double, radius: Double, scale: Double) -> [VectorPath.Point] {
        let r = min(radius, w / 2, h / 2)
        let n = segments(radius: r, angle: .pi / 2, scale: scale)
        var out: [VectorPath.Point] = []
        // Corner centres clockwise from the top right, each arc from its start angle.
        let corners: [(Double, Double, Double)] = [
            (x + w - r, y + r, -.pi / 2), (x + w - r, y + h - r, 0), (x + r, y + h - r, .pi / 2), (x + r, y + r, .pi),
        ]
        for (cx, cy, a0) in corners {
            for i in 0...n {
                let a = a0 + Double(i) / Double(n) * .pi / 2
                out.append(VectorPath.Point(x: cx + r * cos(a), y: cy + r * sin(a)))
            }
        }
        return out
    }

    static func ellipse(x: Double, y: Double, width w: Double, height h: Double, scale: Double) -> [VectorPath.Point] {
        let rx = w / 2, ry = h / 2
        let n = segments(radius: max(rx, ry), angle: 2 * .pi, scale: scale)
        return (0..<n).map { i in
            let a = Double(i) / Double(n) * 2 * .pi
            return VectorPath.Point(x: x + rx + rx * cos(a), y: y + ry + ry * sin(a))
        }
    }

    public func text(_ run: TextRun, font: FontSource, opacity: Double) {
        guard run.color.alpha * opacity > 0, let shaped = font.shape(run, scale: scale), !shaped.glyphs.isEmpty,
              let typeface = typefaces.typeface(path: shaped.path, cssWeight: shaped.cssWeight) else { return }
        let ids = shaped.glyphs.map { UInt16(truncatingIfNeeded: $0.id) }
        let origins = shaped.glyphs.flatMap { [Float($0.x), Float($0.y)] }
        var color = [Float(run.color.red), Float(run.color.green), Float(run.color.blue), Float(run.color.alpha)]
        motu_sk_draw_glyphs(surface, typeface, Float(shaped.size), Int32(ids.count), ids, origins, &color, Float(opacity))
    }

    public func shadow(
        color: RGBA, radius: Double, dx: Double, dy: Double,
        bounds: (x: Double, y: Double, width: Double, height: Double),
        caster: (any Surface) -> Void
    ) {
        guard color.alpha > 0 else { return }
        var c = [Float(color.red), Float(color.green), Float(color.blue), Float(color.alpha)]
        motu_sk_begin_shadow(surface, &c, Float(max(0, radius)), Float(dx), Float(dy))
        caster(self)
        motu_sk_end_shadow(surface)
    }

    public func rgb() -> [UInt8] {
        var out = [UInt8](repeating: 0, count: width * height * 3)
        motu_sk_surface_read_rgb(surface, &out)
        return out
    }

    public func png() -> Data { PNG.encode(rgb: rgb(), width: width, height: height) }

    /// Calls `body` with `shading` as the C face takes it, its stops alive for the call.
    private static func withShading(_ shading: Shading, _ body: (UnsafePointer<motu_sk_shading>) -> Void) {
        var s = motu_sk_shading()
        let stops: [Shading.Stop]
        switch shading {
        case let .solid(c):
            s.kind = 0
            s.solid = (Float(c.red), Float(c.green), Float(c.blue), Float(c.alpha))
            return body(&s)
        case let .linear(start, end, st):
            s.kind = 1
            (s.x0, s.y0, s.x1, s.y1) = (Float(start.x), Float(start.y), Float(end.x), Float(end.y))
            stops = st
        case let .radial(center, r0, r1, aspect, st):
            s.kind = 2
            (s.x0, s.y0, s.r0, s.r1, s.aspect) = (Float(center.x), Float(center.y), Float(r0), Float(r1), Float(aspect))
            stops = st
        case let .angular(center, a0, a1, st):
            s.kind = 3
            (s.x0, s.y0, s.a0, s.a1) = (Float(center.x), Float(center.y), Float(a0), Float(a1))
            stops = st
        }
        guard !stops.isEmpty else { return }
        let locations = stops.map { Float($0.location) }
        let colors = stops.flatMap { [Float($0.color.red), Float($0.color.green), Float($0.color.blue), Float($0.color.alpha)] }
        s.count = Int32(stops.count)
        locations.withUnsafeBufferPointer { l in
            colors.withUnsafeBufferPointer { c in
                s.locations = l.baseAddress
                s.colors = c.baseAddress
                body(&s)
            }
        }
    }
}

/// Skia's typefaces for the font files text is drawn from, one per file and weight, kept for the
/// renderer's life.
public final class Typefaces {
    private var made: [String: OpaquePointer] = [:]

    public init() {}

    deinit { for t in made.values { motu_sk_typeface_free(t) } }

    func typeface(path: String, cssWeight: Double) -> OpaquePointer? {
        let key = "\(path)#\(cssWeight)"
        if let t = made[key] { return t }
        guard let t = motu_sk_typeface_file(path, Float(cssWeight)) else { return nil }
        made[key] = t
        return t
    }
}
