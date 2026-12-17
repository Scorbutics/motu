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
        collect(within: within) { Canvas.cover(shape, x: x, y: y, width: width, height: height, scale: scale, within: within, $0) }
    }

    /// What `path` (points, flattened for `scale`) covers in a picture of `within` device pixels.
    public static func of(_ path: VectorPath, evenOdd: Bool, scale: Double, within: (width: Int, height: Int)) -> Coverage? {
        collect(within: within) { Canvas.cover(path, evenOdd: evenOdd, scale: scale, within: within, $0) }
    }

    private static func collect(within: (width: Int, height: Int), _ run: ((Int, Int, Double) -> Void) -> Void) -> Coverage? {
        var points: [(Int, Int, Double)] = []
        var x0 = Int.max, y0 = Int.max, x1 = Int.min, y1 = Int.min
        run { px, py, c in
            guard c > 0 else { return }
            points.append((px, py, c))
            x0 = min(x0, px); y0 = min(y0, py); x1 = max(x1, px); y1 = max(y1, py)
        }
        guard !points.isEmpty else { return nil }
        let w = x1 - x0 + 1, h = y1 - y0 + 1
        var values = [UInt8](repeating: 0, count: w * h)
        for (px, py, c) in points {
            values[(py - y0) * w + (px - x0)] = UInt8(max(0, min(255, (min(1, c) * 255).rounded())))
        }
        return Coverage(x: x0, y: y0, width: w, height: h, values: values)
    }
}
