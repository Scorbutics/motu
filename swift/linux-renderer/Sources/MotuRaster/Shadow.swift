import Foundation

extension Canvas {
    /// Draws the shadow of what `caster` draws (opaque, in black, on the canvas it is given): its
    /// coverage moved by (`dx`, `dy`) points and blurred by a Gaussian of `radius` points, filled with
    /// `color`. `bounds` (points) holds all the caster draws.
    public func shadow(
        color: RGBA, radius: Double, dx: Double, dy: Double,
        bounds: (x: Double, y: Double, width: Double, height: Double),
        caster: (Canvas) -> Void
    ) {
        guard color.alpha > 0 else { return }
        let layer = Canvas(width: width, height: height, scale: scale, background: .white)
        caster(layer)
        let sigma = max(0, radius) * scale
        let reach = Int(ceil(3 * sigma)) + 1
        let ox = Int((dx * scale).rounded()), oy = Int((dy * scale).rounded())
        // The region the shadow can reach, in pixels of this canvas.
        let x0 = max(0, Int(floor(bounds.x * scale)) + min(0, ox) - reach)
        let y0 = max(0, Int(floor(bounds.y * scale)) + min(0, oy) - reach)
        let x1 = min(width, Int(ceil((bounds.x + bounds.width) * scale)) + max(0, ox) + reach)
        let y1 = min(height, Int(ceil((bounds.y + bounds.height) * scale)) + max(0, oy) + reach)
        let w = x1 - x0, h = y1 - y0
        guard w > 0, h > 0 else { return }
        // The caster's coverage, moved.
        var coverage = [Double](repeating: 0, count: w * h)
        for y in 0..<h {
            let sy = y0 + y - oy
            guard sy >= 0, sy < height else { continue }
            for x in 0..<w {
                let sx = x0 + x - ox
                guard sx >= 0, sx < width else { continue }
                coverage[y * w + x] = 1 - Double(layer.pixels[(sy * width + sx) * 3]) / 255
            }
        }
        if sigma > 0.5 {
            for box in Self.boxes(sigma: sigma) {
                Self.boxBlur(&coverage, width: w, height: h, radius: box)
            }
        }
        for y in 0..<h {
            for x in 0..<w {
                let c = coverage[y * w + x]
                if c > 0 { blendPixel(x0 + x, y0 + y, color, color.alpha * c) }
            }
        }
    }

    /// Three box radii whose successive blurs approach a Gaussian of `sigma` (pixels).
    private static func boxes(sigma: Double) -> [Int] {
        let n = 3.0
        let ideal = (12 * sigma * sigma / n + 1).squareRoot()
        var lower = Int(floor(ideal))
        if lower % 2 == 0 { lower -= 1 }
        let upper = lower + 2
        let m = ((12 * sigma * sigma - n * Double(lower * lower) - 4 * n * Double(lower) - 3 * n) / (-4 * Double(lower) - 4)).rounded()
        return (0..<3).map { Double($0) < m ? (lower - 1) / 2 : (upper - 1) / 2 }
    }

    /// A box blur of `radius` pixels, horizontally then vertically, edges reading as empty.
    private static func boxBlur(_ v: inout [Double], width w: Int, height h: Int, radius r: Int) {
        guard r > 0 else { return }
        let size = Double(2 * r + 1)
        var line = [Double](repeating: 0, count: max(w, h))
        for y in 0..<h {
            var sum = 0.0
            for x in -r...r where x >= 0 && x < w { sum += v[y * w + x] }
            for x in 0..<w {
                line[x] = sum / size
                let add = x + r + 1, drop = x - r
                if add < w { sum += v[y * w + add] }
                if drop >= 0 { sum -= v[y * w + drop] }
            }
            for x in 0..<w { v[y * w + x] = line[x] }
        }
        for x in 0..<w {
            var sum = 0.0
            for y in -r...r where y >= 0 && y < h { sum += v[y * w + x] }
            for y in 0..<h {
                line[y] = sum / size
                let add = y + r + 1, drop = y - r
                if add < h { sum += v[add * w + x] }
                if drop >= 0 { sum -= v[drop * w + x] }
            }
            for y in 0..<h { v[y * w + x] = line[y] }
        }
    }
}
