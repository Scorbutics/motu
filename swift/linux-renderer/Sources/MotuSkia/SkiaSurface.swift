import CMotuSkia
import Foundation
import MotuRaster

/// A settled frame on a Skia surface (its CPU raster surface today), in one of three ways
/// (`MOTU_SKIA_MODE`):
///
/// - `draw` (the default): Skia draws: fills, gradient shaders, blending, glyph runs from the shared
///   shaping, drop-shadow image filters. The EDGES are MotuRaster's, measured against the oracle:
///   curves flattened by bend, coverage exact across a row and over 16 sub-rows down it (rounded
///   rects and ellipses by the distance to their edge), handed to Skia as alpha masks, as Skia's GPU
///   backend draws the paths it rasterizes in software. Judged against the oracle: no frame may
///   score worse than on MotuRaster's canvas.
/// - `native`: Skia's own antialiasing on MotuRaster's flattened polygons too: all of it Skia's.
///   Exact-area edges score worse on hairlines (TimingCurves: ios-samples 16/18 against 17/18).
/// - `exact`: MotuRaster draws and Skia takes each draw's pixels onto its surface: MotuRaster's frame
///   to the bit, Skia computing no pixel.
///
/// GPU or CPU is a later decision: a GPU surface is one more constructor, all three draw on it.
public final class SkiaSurface: Surface {
    public let width: Int
    public let height: Int
    public let scale: Double
    public let mode: Mode
    private let surface: OpaquePointer
    private let typefaces: Typefaces

    public enum Mode: String, Sendable {
        case draw
        case native
        case exact

        /// `MOTU_SKIA_MODE`, else `draw`.
        public static var configured: Mode {
            ProcessInfo.processInfo.environment["MOTU_SKIA_MODE"].flatMap(Mode.init(rawValue:)) ?? .draw
        }
    }

    /// An opaque picture of `width` × `height` device pixels, `scale` of them to a point.
    public init?(width: Int, height: Int, scale: Double, background: RGBA = .white, mode: Mode = .configured, typefaces: Typefaces) {
        self.width = max(1, width)
        self.height = max(1, height)
        self.scale = scale
        self.mode = mode
        self.typefaces = typefaces
        var bg = [Float(background.red), Float(background.green), Float(background.blue), Float(background.alpha)]
        guard let s = motu_sk_surface_raster(Int32(self.width), Int32(self.height), Float(scale), &bg) else { return nil }
        surface = s
        if mode == .exact {
            let canvas = Canvas(width: self.width, height: self.height, scale: scale, background: background)
            let batch = Batch(surface: s, canvas: canvas)
            canvas.blended = { batch.add($0) }
            measured = (canvas, batch)
        }
    }

    /// The picture whose pixels this one draws on (`rows`), kept while it does.
    private var base: SkiaSurface?

    private init(rowsOf base: SkiaSurface, surface: OpaquePointer, typefaces: Typefaces) {
        width = base.width
        height = base.height
        scale = base.scale
        mode = base.mode
        self.surface = surface
        self.typefaces = typefaces
        self.base = base
    }

    /// The same picture, drawn on only in rows `y` … `y + height` (device pixels): one per thread, each
    /// drawing its rows of one picture at once, as the picture drawn whole has them. Skia's own drawing
    /// (`native`) only: the other ways compute coverage for the whole picture. Its own typefaces; text
    /// drawn on it needs its own `FontSource` too.
    public func rows(y: Int, height rows: Int, typefaces: Typefaces = Typefaces()) -> SkiaSurface? {
        precondition(mode == .native, "rows of a picture are drawn by Skia alone")
        guard let s = motu_sk_surface_rows(surface, Int32(y), Int32(rows)) else { return nil }
        return SkiaSurface(rowsOf: self, surface: s, typefaces: typefaces)
    }

    /// MotuRaster's canvas, handing what it computes to the batch Skia composites.
    private var measured: (canvas: Canvas, batch: Batch)?

    deinit { motu_sk_surface_free(surface) }

    public func fill(_ shape: FillShape, x: Double, y: Double, width w: Double, height h: Double, shading: Shading, opacity: Double) {
        if let (canvas, batch) = measured {
            canvas.fill(shape, x: x, y: y, width: w, height: h, shading: shading, opacity: opacity)
            return batch.flush()
        }
        guard w > 0, h > 0 else { return }
        switch shape {
        case .rect, .roundedRect(radius: 0):
            Self.withShading(shading) {
                motu_sk_fill_shape(surface, 0, Float(x), Float(y), Float(w), Float(h), 0, $0, Float(opacity))
            }
        case .roundedRect where hasMasks, .ellipse where hasMasks:
            fill(Coverage.of(shape, x: x, y: y, width: w, height: h, scale: scale, within: (width, height)), shading: shading, opacity: opacity)
        case let .roundedRect(radius):
            fill(polygons: [Self.roundedRect(x: x, y: y, width: w, height: h, radius: radius, scale: scale)], evenOdd: false, shading: shading, opacity: opacity)
        case .ellipse:
            fill(polygons: [Self.ellipse(x: x, y: y, width: w, height: h, scale: scale)], evenOdd: false, shading: shading, opacity: opacity)
        }
    }

    public func fill(path svg: String, evenOdd: Bool, shading: Shading, opacity: Double) {
        if let (canvas, batch) = measured {
            canvas.fill(path: svg, evenOdd: evenOdd, shading: shading, opacity: opacity)
            return batch.flush()
        }
        guard opacity > 0 else { return }
        if hasMasks {
            return fill(Coverage.of(vector(svg), evenOdd: evenOdd, scale: scale, within: (width, height)), shading: shading, opacity: opacity)
        }
        fill(polygons: vector(svg).polygons, evenOdd: evenOdd, shading: shading, opacity: opacity)
    }

    /// Fills MotuRaster's coverage with `shading`: Skia shades and blends, MotuRaster said how much of
    /// each pixel the edge covers.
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
        // Measured: the clips are MotuRaster's masks, applied to what it computes inside.
        if let (canvas, _) = measured { return canvas.clipped(to: clips, draw) }
        motu_sk_save(surface)
        for clip in clips {
            if hasMasks, let rect = Coverage.wholePixels(vector(clip.svg), scale: scale) {
                motu_sk_clip_pixels(surface, Int32(rect.x), Int32(rect.y), Int32(rect.width), Int32(rect.height))
            } else if hasMasks {
                let c = clipCoverage(clip.svg, evenOdd: clip.evenOdd)
                c.values.withUnsafeBufferPointer {
                    motu_sk_clip_coverage(surface, Int32(c.x), Int32(c.y), Int32(c.width), Int32(c.height), $0.baseAddress)
                }
            } else {
                Self.withPolygons(vector(clip.svg).polygons) { xy, sizes, count in
                    motu_sk_clip_polygons(surface, xy, sizes, count, clip.evenOdd)
                }
            }
        }
        draw()
        motu_sk_restore(surface)
    }

    /// A mask is of the picture's own pixels: under a matrix the edges are Skia's, which moves them with it.
    private var hasMasks: Bool { mode == .draw && moved == 0 }

    /// How many matrices what is being drawn is under.
    private var moved = 0

    public func placed(by matrix: [Double], _ draw: () -> Void) {
        guard matrix.count == 6, measured == nil else { return draw() }
        motu_sk_save(surface)
        motu_sk_concat(surface, matrix.map { Float($0) })
        moved += 1
        draw()
        moved -= 1
        motu_sk_restore(surface)
    }

    public func projected(by matrix: [Double], _ draw: () -> Void) {
        guard matrix.count == 9, measured == nil else { return draw() }
        motu_sk_save(surface)
        motu_sk_project(surface, matrix.map { Float($0) })
        moved += 1
        draw()
        moved -= 1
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
        if let (canvas, batch) = measured {
            canvas.text(run, font: font, opacity: opacity)
            return batch.flush()
        }
        guard run.color.alpha * opacity > 0, let shaped = font.shape(run, scale: scale), !shaped.glyphs.isEmpty,
              let typeface = typefaces.typeface(path: shaped.path, cssWeight: shaped.cssWeight) else { return }
        let ids = shaped.glyphs.map { UInt16(truncatingIfNeeded: $0.id) }
        let origins = shaped.glyphs.flatMap { [Float($0.x), Float($0.y)] }
        var color = [Float(run.color.red), Float(run.color.green), Float(run.color.blue), Float(run.color.alpha)]
        motu_sk_draw_glyphs(surface, typeface, Float(shaped.size), Int32(ids.count), ids, origins, &color, Float(opacity))
    }

    /// Skia decodes and draws it, inside Skia's clips; measured (`exact`), MotuRaster draws, and it draws
    /// no images.
    public func image(file: String, x: Double, y: Double, width w: Double, height h: Double, tint: RGBA?, opacity: Double, tone: [Float]?, smooth: Bool) -> Bool {
        guard measured == nil else { return false }
        guard var c = tint.map({ [Float($0.red), Float($0.green), Float($0.blue), Float($0.alpha)] }) else {
            return motu_sk_draw_image_file(surface, file, Float(x), Float(y), Float(w), Float(h), nil, tone, smooth, Float(opacity))
        }
        return motu_sk_draw_image_file(surface, file, Float(x), Float(y), Float(w), Float(h), &c, tone, smooth, Float(opacity))
    }

    public func shadow(
        color: RGBA, radius: Double, dx: Double, dy: Double,
        bounds: (x: Double, y: Double, width: Double, height: Double),
        caster: (any Surface) -> Void
    ) {
        if let (canvas, batch) = measured {
            // The caster is drawn on a canvas of its own (its pixels, not handed on); the shadow MotuRaster
            // blurs from it is.
            canvas.shadow(color: color, radius: radius, dx: dx, dy: dy, bounds: bounds) { layer in caster(layer) }
            return batch.flush()
        }
        guard color.alpha > 0 else { return }
        var c = [Float(color.red), Float(color.green), Float(color.blue), Float(color.alpha)]
        motu_sk_begin_shadow(surface, &c, Float(max(0, radius)), Float(dx), Float(dy), Float(bounds.x), Float(bounds.y), Float(bounds.width), Float(bounds.height))
        caster(self)
        motu_sk_end_shadow(surface)
    }

    public func blurred(radius: Double, bounds: (x: Double, y: Double, width: Double, height: Double)?, _ draw: (any Surface) -> Void) {
        guard measured == nil, radius > 0 else { return draw(self) }
        let b = bounds ?? (0, 0, 0, 0)
        motu_sk_begin_blur(surface, Float(radius), Float(b.x), Float(b.y), Float(b.width), Float(b.height))
        draw(self)
        motu_sk_end_shadow(surface)
    }

    public func blended(_ mode: Int32, _ draw: (any Surface) -> Void) {
        guard measured == nil else { return draw(self) }
        motu_sk_begin_blend(surface, mode)
        draw(self)
        motu_sk_end_shadow(surface)
    }

    public func backdrop(x: Double, y: Double, width w: Double, height h: Double, blur: Double, saturation: Double, curve: [Double], opacity: Double) {
        guard opacity > 0, let r = pixelRect(x: x, y: y, width: w, height: h) else { return }
        var under = [UInt8](repeating: 255, count: r.width * r.height * 4)
        motu_sk_surface_read_rgba(surface, Int32(r.x), Int32(r.y), Int32(r.width), Int32(r.height), &under)
        var shown = Backdrop.blurred(under, width: r.width, height: r.height, deviation: blur * scale, saturation: saturation, curve: curve)
        // The composited pixels are premultiplied.
        if opacity < 1 { for i in shown.indices { shown[i] = UInt8((Double(shown[i]) * opacity).rounded()) } }
        motu_sk_composite(surface, Int32(r.x), Int32(r.y), Int32(r.width), Int32(r.height), shown)
    }

    public func rgb() -> [UInt8] {
        var out = [UInt8](repeating: 0, count: width * height * 3)
        motu_sk_surface_read_rgb(surface, &out)
        return out
    }

    public func png() -> Data { PNG.encode(rgb: rgb(), width: width, height: height) }

    /// Draws what `draw` draws only in the rectangle (device pixels), made `background` first: the
    /// rest of the picture stays as it was.
    public func redraw(x: Int, y: Int, width w: Int, height h: Int, background: RGBA = .white, _ draw: () -> Void) {
        var bg = [Float(background.red), Float(background.green), Float(background.blue), Float(background.alpha)]
        motu_sk_begin_damage(surface, Int32(x), Int32(y), Int32(w), Int32(h), &bg)
        draw()
        motu_sk_end_damage(surface)
    }

    /// Starts the picture again, all `background` (for a live frame drawn over the one before).
    public func clear(_ background: RGBA = .white) {
        var bg = [Float(background.red), Float(background.green), Float(background.blue), Float(background.alpha)]
        motu_sk_surface_clear(surface, &bg)
    }

    /// The rectangle (device pixels) as a PNG for a LIVE frame: fast to make, not small (Skia's encoder,
    /// Sub filter, zlib level 1). Nil when it could not be encoded.
    public func livePNG(x: Int, y: Int, width w: Int, height h: Int) -> [UInt8]? {
        var out: UnsafeMutablePointer<UInt8>?
        let size = motu_sk_encode_png(surface, Int32(x), Int32(y), Int32(w), Int32(h), false, &out)
        guard size > 0, let out else { return nil }
        defer { motu_sk_free(out) }
        return Array(UnsafeBufferPointer(start: out, count: size))
    }

    /// The whole picture as a PNG that keeps what is transparent in it.
    public func picture() -> Data? {
        var out: UnsafeMutablePointer<UInt8>?
        let size = motu_sk_encode_png(surface, 0, 0, Int32(width), Int32(height), true, &out)
        guard size > 0, let out else { return nil }
        defer { motu_sk_free(out) }
        return Data(bytes: out, count: size)
    }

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

/// The pixels one draw of MotuRaster's changed, sent to Skia as MotuRaster left them.
final class Batch {
    private let surface: OpaquePointer
    private unowned let canvas: Canvas
    private var touched: [Int] = []
    private var x0 = Int.max, y0 = Int.max, x1 = Int.min, y1 = Int.min

    init(surface: OpaquePointer, canvas: Canvas) {
        self.surface = surface
        self.canvas = canvas
    }

    func add(_ index: Int) {
        touched.append(index)
        let x = index % canvas.width, y = index / canvas.width
        x0 = min(x0, x); y0 = min(y0, y); x1 = max(x1, x); y1 = max(y1, y)
    }

    func flush() {
        defer {
            touched.removeAll(keepingCapacity: true)
            x0 = .max; y0 = .max; x1 = .min; y1 = .min
        }
        guard !touched.isEmpty else { return }
        let w = x1 - x0 + 1, h = y1 - y0 + 1, width = canvas.width
        var rgba = [UInt8](repeating: 0, count: w * h * 4)
        canvas.pixels.withUnsafeBufferPointer { px in
            for i in touched {
                let j = ((i / width - y0) * w + (i % width - x0)) * 4
                rgba[j] = px[i * 3]; rgba[j + 1] = px[i * 3 + 1]; rgba[j + 2] = px[i * 3 + 2]; rgba[j + 3] = 255
            }
        }
        motu_sk_composite(surface, Int32(x0), Int32(y0), Int32(w), Int32(h), rgba)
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
