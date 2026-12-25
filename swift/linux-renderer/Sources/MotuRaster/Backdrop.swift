import Foundation

/// What a bar shows of what is drawn under it: the picture there, blurred and made more vivid.
///
/// The blur is a Gaussian that sees only what lies under the bar, mirrored at its edges: what is just
/// outside does not reach in (the oracle's bars over yellow and white rows, motu's TabBarProbe and
/// ScrollEdgeProbe, capture 51113133664: mirrored, a deviation of 24 points is within 1.4 levels of 255;
/// the rows outside let in, or the edge's own pixels repeated, are further off).
public enum Backdrop {
    /// `rgba` (`width` × `height` pixels, 4 bytes each, its alpha not read) blurred by a Gaussian of
    /// `deviation` pixels, its colours `saturation` times as far from their grey; before that each brightness made what
    /// `curve` (a cubic Bézier's four values, evenly apart, 0 to 1) makes of it, if given. Opaque RGBA.
    public static func blurred(_ rgba: [UInt8], width w: Int, height h: Int, deviation: Double, saturation: Double, curve: [Double] = []) -> [UInt8] {
        guard w > 0, h > 0, rgba.count >= w * h * 4 else { return rgba }
        // Averaged into cells a sixth of the deviation wide first: the blur leaves nothing finer.
        let cell = max(1, Int(deviation / 6))
        let cw = (w + cell - 1) / cell, ch = (h + cell - 1) / cell
        var cells = [Float](repeating: 0, count: cw * ch * 3)
        rgba.withUnsafeBufferPointer { p in
            for cy in 0..<ch {
                let y0 = cy * cell, y1 = min(h, y0 + cell)
                for cx in 0..<cw {
                    let x0 = cx * cell, x1 = min(w, x0 + cell)
                    var (r, g, b) = (0, 0, 0)
                    for y in y0..<y1 {
                        for i in stride(from: (y * w + x0) * 4, to: (y * w + x1) * 4, by: 4) {
                            r += Int(p[i])
                            g += Int(p[i + 1])
                            b += Int(p[i + 2])
                        }
                    }
                    let n = Float((y1 - y0) * (x1 - x0)), o = (cy * cw + cx) * 3
                    cells[o] = Float(r) / n
                    cells[o + 1] = Float(g) / n
                    cells[o + 2] = Float(b) / n
                }
            }
        }
        if curve.count == 4 {
            let v = curve.map { Float($0) * 255 }
            for i in stride(from: 0, to: cells.count, by: 3) {
                let grey = 0.2126 * cells[i] + 0.7152 * cells[i + 1] + 0.0722 * cells[i + 2]
                let t = min(1, grey / 255), u = 1 - t
                let shown = u * u * u * v[0] + 3 * u * u * t * v[1] + 3 * u * t * t * v[2] + t * t * t * v[3]
                for k in i..<(i + 3) { cells[k] += shown - grey }
            }
        }
        let sigma = deviation / Double(cell)
        cells = blur(cells, count: cw, lines: ch, step: 3, stride: cw * 3, sigma: sigma)
        cells = blur(cells, count: ch, lines: cw, step: cw * 3, stride: 3, sigma: sigma)
        let s = Float(saturation)
        for i in stride(from: 0, to: cells.count, by: 3) {
            let grey = 0.2126 * cells[i] + 0.7152 * cells[i + 1] + 0.0722 * cells[i + 2]
            for k in i..<(i + 3) { cells[k] = min(255, max(0, grey + s * (cells[k] - grey))) }
        }
        // Back to pixels, between the cells' centres.
        var out = [UInt8](repeating: 255, count: w * h * 4)
        let across = (0..<w).map { place($0, cell: cell, count: cw) }
        out.withUnsafeMutableBufferPointer { out in
            for y in 0..<h {
                let v = place(y, cell: cell, count: ch)
                for x in 0..<w {
                    let u = across[x], o = (y * w + x) * 4
                    for k in 0..<3 {
                        let a = cells[(v.at * cw + u.at) * 3 + k], b = cells[(v.at * cw + u.next) * 3 + k]
                        let c = cells[(v.next * cw + u.at) * 3 + k], d = cells[(v.next * cw + u.next) * 3 + k]
                        let top = a + (b - a) * u.part, bottom = c + (d - c) * u.part
                        out[o + k] = UInt8((top + (bottom - top) * v.part).rounded())
                    }
                }
            }
        }
        return out
    }

    /// The two cells a pixel lies between, and how far it is from the first to the second.
    private static func place(_ pixel: Int, cell: Int, count: Int) -> (at: Int, next: Int, part: Float) {
        let p = (Float(pixel) + 0.5) / Float(cell) - 0.5
        guard p > 0 else { return (0, 0, 0) }
        let at = min(Int(p), count - 1)
        return (at, min(at + 1, count - 1), min(1, p - Float(at)))
    }

    /// `lines` lines of `count` cells, `step` apart along a line and `stride` from one to the next, blurred
    /// along it, mirrored at its ends.
    private static func blur(_ v: [Float], count: Int, lines: Int, step: Int, stride: Int, sigma: Double) -> [Float] {
        guard sigma > 0.1, count > 1 else { return v }
        let reach = Int(ceil(3 * sigma))
        var weights = (-reach...reach).map { Float(exp(-Double($0 * $0) / (2 * sigma * sigma))) }
        let sum = weights.reduce(0, +)
        weights = weights.map { $0 / sum }
        let period = 2 * count
        let from = (-reach..<(count + reach)).map { i -> Int in
            let m = ((i % period) + period) % period
            return m < count ? m : period - 1 - m
        }
        var out = v
        for line in 0..<lines {
            for i in 0..<count {
                for k in 0..<3 {
                    var total: Float = 0
                    for (j, weight) in weights.enumerated() { total += weight * v[line * stride + from[i + j] * step + k] }
                    out[line * stride + i * step + k] = total
                }
            }
        }
        return out
    }
}

extension Canvas {
    /// The rect (points) made what `Backdrop` makes of what is drawn there so far.
    public func backdrop(x: Double, y: Double, width w: Double, height h: Double, blur: Double, saturation: Double, curve: [Double], opacity: Double) {
        guard let r = pixelRect(x: x, y: y, width: w, height: h) else { return }
        var under = [UInt8](repeating: 255, count: r.width * r.height * 4)
        for row in 0..<r.height {
            for column in 0..<r.width {
                let i = ((r.y + row) * width + r.x + column) * 3, o = (row * r.width + column) * 4
                (under[o], under[o + 1], under[o + 2]) = (pixels[i], pixels[i + 1], pixels[i + 2])
            }
        }
        let shown = Backdrop.blurred(under, width: r.width, height: r.height, deviation: blur * scale, saturation: saturation, curve: curve)
        for row in 0..<r.height {
            for column in 0..<r.width {
                let o = (row * r.width + column) * 4
                let c = RGBA(red: Double(shown[o]) / 255, green: Double(shown[o + 1]) / 255, blue: Double(shown[o + 2]) / 255)
                blendPixel(r.x + column, r.y + row, c, opacity)
            }
        }
    }
}

extension Surface {
    /// The whole pixels a rect (points) covers, inside the picture; nil when there are none.
    public func pixelRect(x: Double, y: Double, width w: Double, height h: Double) -> (x: Int, y: Int, width: Int, height: Int)? {
        let x0 = max(0, Int((x * scale).rounded())), y0 = max(0, Int((y * scale).rounded()))
        let x1 = min(width, Int(((x + w) * scale).rounded())), y1 = min(height, Int(((y + h) * scale).rounded()))
        return x1 > x0 && y1 > y0 ? (x0, y0, x1 - x0, y1 - y0) : nil
    }
}
