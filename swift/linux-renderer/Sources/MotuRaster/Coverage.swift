import Foundation

/// How much of each pixel a fill covers, in a box of device pixels: MotuRaster's own coverage, for a
/// surface that composites it (Skia) so that both draw the same edges. Values are 0…255.
public struct Coverage: Sendable {
    public let x: Int
    public let y: Int
    public let width: Int
    public let height: Int
    public var values: [UInt8]

    public init(x: Int, y: Int, width: Int, height: Int, values: [UInt8]) {
        self.x = x
        self.y = y
        self.width = width
        self.height = height
        self.values = values
    }

    /// What `shape` (points) covers in a picture of `within` device pixels at `scale`; nil when nothing.
    public static func of(
        _ shape: FillShape, x: Double, y: Double, width: Double, height: Double, scale: Double,
        within: (width: Int, height: Int)
    ) -> Coverage? {
        guard width > 0, height > 0 else { return nil }
        return collect(x: x * scale ... (x + width) * scale, y: y * scale ... (y + height) * scale, within: within) { put in
            Canvas.cover(shape, x: x, y: y, width: width, height: height, scale: scale, within: within) { px, py, c in
                put(py, px, c)
            }
        }
    }

    /// What `path` (points, flattened for `scale`) covers in a picture of `within` device pixels.
    public static func of(_ path: VectorPath, evenOdd: Bool, scale: Double, within: (width: Int, height: Int)) -> Coverage? {
        var x0 = Double.infinity, y0 = Double.infinity, x1 = -Double.infinity, y1 = -Double.infinity
        for polygon in path.polygons {
            for p in polygon { x0 = min(x0, p.x); y0 = min(y0, p.y); x1 = max(x1, p.x); y1 = max(y1, p.y) }
        }
        guard x0 < x1, y0 < y1 else { return nil }
        return collect(x: x0 * scale ... x1 * scale, y: y0 * scale ... y1 * scale, within: within) { put in
            Canvas.coverRows(path, evenOdd: evenOdd, scale: scale, within: within) { py, lo, row in
                for i in row.indices { put(py, lo + i, row[i]) }
            }
        }
    }

    /// The whole device pixels a clip or a fill of `path` is, where it is a rectangle of them.
    public static func wholePixels(_ path: VectorPath, scale: Double) -> (x: Int, y: Int, width: Int, height: Int)? {
        guard path.polygons.count == 1, var p = path.polygons.first else { return nil }
        if p.count == 5, p[0] == p[4] { p.removeLast() }
        guard p.count == 4 else { return nil }
        let turns = (p[0].y == p[1].y && p[1].x == p[2].x && p[2].y == p[3].y && p[3].x == p[0].x)
            || (p[0].x == p[1].x && p[1].y == p[2].y && p[2].x == p[3].x && p[3].y == p[0].y)
        guard turns else { return nil }
        let edges = [min(p[0].x, p[2].x), min(p[0].y, p[2].y), max(p[0].x, p[2].x), max(p[0].y, p[2].y)].map { $0 * scale }
        // (Nearer to a pixel than a value of 255 can say.)
        guard edges.allSatisfy({ abs($0) < 1e6 && abs($0 - $0.rounded()) < 1e-4 }) else { return nil }
        let e = edges.map { Int($0.rounded()) }
        return e[0] < e[2] && e[1] < e[3] ? (e[0], e[1], e[2] - e[0], e[3] - e[1]) : nil
    }

    /// The box is where the shape is, inside the picture.
    @inline(__always)
    private static func collect(
        x: ClosedRange<Double>, y: ClosedRange<Double>, within: (width: Int, height: Int),
        _ run: ((Int, Int, Double) -> Void) -> Void
    ) -> Coverage? {
        let x0 = Int(max(0, min(Double(within.width), x.lowerBound.rounded(.down)))), y0 = Int(max(0, min(Double(within.height), y.lowerBound.rounded(.down))))
        let x1 = Int(max(0, min(Double(within.width), x.upperBound.rounded(.up)))), y1 = Int(max(0, min(Double(within.height), y.upperBound.rounded(.up))))
        guard x0 < x1, y0 < y1 else { return nil }
        let w = x1 - x0
        var values = [UInt8](repeating: 0, count: w * (y1 - y0)), isEmpty = true
        values.withUnsafeMutableBufferPointer { values in
            run { py, px, c in
                // (At the picture's edge a path is said to touch the pixel past its box, by nothing.)
                guard c > 0, px >= x0, px < x1, py >= y0, py < y1 else { return }
                values[(py - y0) * w + px - x0] = c >= 1 ? 255 : UInt8((c * 255).rounded())
                isEmpty = false
            }
        }
        return isEmpty ? nil : Coverage(x: x0, y: y0, width: w, height: y1 - y0, values: values)
    }
}
