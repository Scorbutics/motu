import Foundation

/// What a settled frame is drawn on: the drawing a frame's items need, in points, whatever draws the
/// pixels. `Canvas` draws them itself on the CPU; MotuSkia's `SkiaSurface` has Skia draw them, on its
/// CPU raster today and on a GPU surface when interactive use needs one. The renderer draws through
/// this alone, so the two give the same frame for the same items.
public protocol Surface: AnyObject {
    /// Device pixels across and down.
    var width: Int { get }
    var height: Int { get }
    /// Device pixels to a point.
    var scale: Double { get }

    /// Fills `shape` in the rect (points) with `shading`, `opacity` applied on top of its alpha.
    func fill(_ shape: FillShape, x: Double, y: Double, width: Double, height: Double, shading: Shading, opacity: Double)
    /// Fills the SVG path data (absolute M, L, Q, C, Z in points, as the engine's snapshot writes it).
    func fill(path svg: String, evenOdd: Bool, shading: Shading, opacity: Double)
    /// Draws what `draw` draws only where every one of `clips` (SVG path data, points) covers.
    func clipped(to clips: [(svg: String, evenOdd: Bool)], _ draw: () -> Void)
    /// Draws what `draw` draws taken by `matrix` (`a, b, c, d, tx, ty`, points): turned, scaled, mirrored.
    func placed(by matrix: [Double], _ draw: () -> Void)
    /// Draws what `draw` draws as `matrix` projects it (rows for a point `x, y, 1`, points): seen in perspective.
    func projected(by matrix: [Double], _ draw: () -> Void)
    /// Draws a run of text where the engine set it, shaped from `font`.
    func text(_ run: TextRun, font: FontSource, opacity: Double)
    /// Draws the shadow of what `caster` draws (opaque, in black, on the surface it is given): its
    /// coverage moved by (`dx`, `dy`) points and blurred by a Gaussian of `radius` points, in `color`.
    /// `bounds` (points) holds all the caster draws.
    func shadow(
        color: RGBA, radius: Double, dx: Double, dy: Double,
        bounds: (x: Double, y: Double, width: Double, height: Double),
        caster: (any Surface) -> Void
    )
    /// Draws what `draw` draws (on the surface it is given) blurred by a Gaussian of `radius` points. `bounds` (points)
    /// holds all it draws; nil when that is not known.
    func blurred(radius: Double, bounds: (x: Double, y: Double, width: Double, height: Double)?, _ draw: (any Surface) -> Void)
    /// Draws what `draw` draws together, then blends it with what is there: `mode` as Core Graphics numbers it.
    func blended(_ mode: Int32, _ draw: (any Surface) -> Void)
    /// Draws the image file (PNG or JPEG) stretched to the rect (points); a template (`tint` given) in
    /// that colour. `tone`: a 4 × 5 matrix its colours go through. `smooth`: its pixels are blended where it is drawn at
    /// another size. False when this surface draws no images, or cannot read the file.
    @discardableResult
    func image(file: String, x: Double, y: Double, width: Double, height: Double, tint: RGBA?, opacity: Double, tone: [Float]?, smooth: Bool) -> Bool
    /// Makes the rect (points) what is drawn there so far, seen through a bar: blurred by a Gaussian of
    /// `blur` points, its colours `saturation` times as far from their grey, after `curve` if it has one (`Backdrop`).
    func backdrop(x: Double, y: Double, width: Double, height: Double, blur: Double, saturation: Double, curve: [Double], opacity: Double)
    /// The picture, RGB, row after row.
    func rgb() -> [UInt8]
    /// The picture as a PNG file.
    func png() -> Data
}

extension Surface {
    @discardableResult
    public func image(file: String, x: Double, y: Double, width: Double, height: Double, tint: RGBA?, opacity: Double) -> Bool {
        image(file: file, x: x, y: y, width: width, height: height, tint: tint, opacity: opacity, tone: nil, smooth: true)
    }
}

extension Canvas: Surface {
    /// MotuRaster only moves what is placed: it turns and scales nothing.
    public func placed(by matrix: [Double], _ draw: () -> Void) { draw() }

    /// MotuRaster sees nothing in perspective.
    public func projected(by matrix: [Double], _ draw: () -> Void) { draw() }

    /// MotuRaster draws no images yet.
    public func image(file: String, x: Double, y: Double, width: Double, height: Double, tint: RGBA?, opacity: Double, tone: [Float]?, smooth: Bool) -> Bool {
        false
    }

    public func fill(path svg: String, evenOdd: Bool, shading: Shading, opacity: Double) {
        fill(VectorPath(svg: svg, scale: scale), evenOdd: evenOdd, shading: shading, opacity: opacity)
    }

    public func clipped(to clips: [(svg: String, evenOdd: Bool)], _ draw: () -> Void) {
        clipped(to: clips.map { (path: VectorPath(svg: $0.svg, scale: scale), evenOdd: $0.evenOdd) }, draw)
    }

    public func shadow(
        color: RGBA, radius: Double, dx: Double, dy: Double,
        bounds: (x: Double, y: Double, width: Double, height: Double),
        caster: (any Surface) -> Void
    ) {
        shadow(color: color, radius: radius, dx: dx, dy: dy, bounds: bounds) { (layer: Canvas) in caster(layer) }
    }

    /// MotuRaster blurs shadows and backdrops only: a drawing stays sharp.
    public func blurred(radius: Double, bounds: (x: Double, y: Double, width: Double, height: Double)?, _ draw: (any Surface) -> Void) { draw(self) }
    /// Not blended here: this one draws over what is there, and not at all what would only take from it.
    public func blended(_ mode: Int32, _ draw: (any Surface) -> Void) { if mode != 16, mode != 23 { draw(self) } }

    public func rgb() -> [UInt8] { pixels }
}
