import Foundation

/// A path in points, its curves flattened into polygons: what a fill covers when it is not a
/// rect, a rounded rect or an ellipse.
public struct VectorPath: Hashable, Sendable {
    public struct Point: Hashable, Sendable {
        public var x: Double
        public var y: Double
        public init(x: Double, y: Double) { self.x = x; self.y = y }
    }

    /// Closed polygons: a fill closes every subpath.
    public var polygons: [[Point]]

    public init(polygons: [[Point]]) {
        self.polygons = polygons
    }

    /// The smallest rect holding every point: `(x, y, width, height)`.
    public var bounds: (x: Double, y: Double, width: Double, height: Double) {
        let points = polygons.joined()
        guard let first = points.first else { return (0, 0, 0, 0) }
        var minX = first.x, minY = first.y, maxX = first.x, maxY = first.y
        for p in points {
            minX = min(minX, p.x); minY = min(minY, p.y); maxX = max(maxX, p.x); maxY = max(maxY, p.y)
        }
        return (minX, minY, maxX - minX, maxY - minY)
    }

    /// Reads SVG path data made of absolute `M`, `L`, `Q`, `C` and `Z` commands, as the engine's
    /// snapshot writes them. Curves are flattened finely enough for `scale` pixels to a point.
    public init(svg: String, scale: Double = 3) {
        var polygons: [[Point]] = []
        var current: [Point] = []
        var pen = Point(x: 0, y: 0)
        var start = pen
        var command: Character = "M"
        var numbers: [Double] = []
        // The tolerance, in points, between a curve and its polyline.
        let tolerance = 0.1 / max(scale, 1)
        func finish() {
            if current.count > 2 { polygons.append(current) }
            current = []
        }
        func run() {
            func point(_ i: Int) -> Point { Point(x: numbers[i], y: numbers[i + 1]) }
            switch command {
            case "M":
                guard numbers.count >= 2 else { return }
                finish()
                pen = point(0); start = pen
                current = [pen]
                // Further pairs after a move are lines.
                for i in stride(from: 2, to: numbers.count - 1, by: 2) { pen = point(i); current.append(pen) }
            case "L":
                for i in stride(from: 0, to: numbers.count - 1, by: 2) {
                    if current.isEmpty { current = [pen] }
                    pen = point(i); current.append(pen)
                }
            case "Q":
                for i in stride(from: 0, to: numbers.count - 3, by: 4) {
                    if current.isEmpty { current = [pen] }
                    let c = point(i), p = point(i + 2)
                    let n = Self.steps(Self.distance(Point(x: pen.x - 2 * c.x + p.x, y: pen.y - 2 * c.y + p.y), Point(x: 0, y: 0)) / 4, tolerance)
                    for s in 1...n {
                        let t = Double(s) / Double(n), u = 1 - t
                        current.append(Point(
                            x: u * u * pen.x + 2 * u * t * c.x + t * t * p.x,
                            y: u * u * pen.y + 2 * u * t * c.y + t * t * p.y
                        ))
                    }
                    pen = p
                }
            case "C":
                for i in stride(from: 0, to: numbers.count - 5, by: 6) {
                    if current.isEmpty { current = [pen] }
                    let c1 = point(i), c2 = point(i + 2), p = point(i + 4)
                    let n = Self.steps(0.75 * max(
                        Self.distance(Point(x: pen.x - 2 * c1.x + c2.x, y: pen.y - 2 * c1.y + c2.y), Point(x: 0, y: 0)),
                        Self.distance(Point(x: c1.x - 2 * c2.x + p.x, y: c1.y - 2 * c2.y + p.y), Point(x: 0, y: 0))
                    ), tolerance)
                    for s in 1...n {
                        let t = Double(s) / Double(n), u = 1 - t
                        let a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
                        current.append(Point(
                            x: a * pen.x + b * c1.x + c * c2.x + d * p.x,
                            y: a * pen.y + b * c1.y + c * c2.y + d * p.y
                        ))
                    }
                    pen = p
                }
            case "Z", "z":
                finish()
                pen = start
            default:
                break
            }
        }
        var token = ""
        func flushNumber() {
            if let value = Double(token) { numbers.append(value) }
            token = ""
        }
        for ch in svg {
            if ch.isLetter, ch != "e", ch != "E" {
                flushNumber()
                run()
                command = ch
                numbers = []
            } else if ch == " " || ch == "," {
                flushNumber()
            } else if ch == "-", !token.isEmpty, token.last != "e", token.last != "E" {
                flushNumber()
                token = "-"
            } else {
                token.append(ch)
            }
        }
        flushNumber()
        run()
        finish()
        self.polygons = polygons
    }

    /// How many chords keep a curve within `tolerance` of them: `bend` bounds how far the curve
    /// strays from one chord across it (a quarter of a quadratic's second difference, three quarters
    /// of a cubic's largest), and n chords stray 1/n² of it.
    private static func steps(_ bend: Double, _ tolerance: Double) -> Int {
        guard bend.isFinite, bend > 0 else { return 1 }
        return min(max(Int((bend / tolerance).squareRoot().rounded(.up)), 1), 512)
    }

    private static func distance(_ a: Point, _ b: Point) -> Double {
        ((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)).squareRoot()
    }
}

/// What colours a fill: one colour, or a gradient whose geometry is in points.
public enum Shading: Equatable, Sendable {
    public struct Stop: Equatable, Sendable {
        public var location: Double
        public var color: RGBA
        public init(location: Double, color: RGBA) { self.location = location; self.color = color }
    }

    case solid(RGBA)
    /// Along the line from `start` to `end`, flat past either end.
    case linear(start: VectorPath.Point, end: VectorPath.Point, stops: [Stop])
    /// From `startRadius` to `endRadius` around `center`, the vertical radius `aspect` times the
    /// horizontal one.
    case radial(center: VectorPath.Point, startRadius: Double, endRadius: Double, aspect: Double, stops: [Stop])
    /// Around `center` from `startAngle` to `endAngle`, radians clockwise on screen from the
    /// positive x axis.
    case angular(center: VectorPath.Point, startAngle: Double, endAngle: Double, stops: [Stop])

    /// The colour at a point (in points).
    public func color(x: Double, y: Double) -> RGBA {
        switch self {
        case let .solid(color):
            return color
        case let .linear(start, end, stops):
            let dx = end.x - start.x, dy = end.y - start.y
            let length = dx * dx + dy * dy
            let t = length > 0 ? ((x - start.x) * dx + (y - start.y) * dy) / length : 0
            return Self.color(at: t, stops)
        case let .radial(center, r0, r1, aspect, stops):
            let dx = x - center.x, dy = (y - center.y) / (aspect > 0 ? aspect : 1)
            let d = (dx * dx + dy * dy).squareRoot()
            let t = r1 != r0 ? (d - r0) / (r1 - r0) : (d >= r1 ? 1 : 0)
            return Self.color(at: t, stops)
        case let .angular(center, a0, a1, stops):
            let span = a1 - a0
            guard span != 0 else { return Self.color(at: 0, stops) }
            var angle = atan2(y - center.y, x - center.x) - a0
            let turn = 2 * Double.pi
            angle = angle.truncatingRemainder(dividingBy: turn)
            if angle < 0 { angle += turn }
            if span < 0 { angle -= turn }
            return Self.color(at: angle / span, stops)
        }
    }

    /// The colour `t` along the stops, clamped to the first and last.
    static func color(at t: Double, _ stops: [Stop]) -> RGBA {
        guard let first = stops.first, let last = stops.last else { return RGBA(red: 0, green: 0, blue: 0, alpha: 0) }
        if t <= first.location { return first.color }
        if t >= last.location { return last.color }
        for i in 1..<stops.count where t <= stops[i].location {
            let a = stops[i - 1], b = stops[i]
            let span = b.location - a.location
            let f = span > 0 ? (t - a.location) / span : 1
            func mix(_ p: Double, _ q: Double) -> Double { p + (q - p) * f }
            return RGBA(
                red: mix(a.color.red, b.color.red), green: mix(a.color.green, b.color.green),
                blue: mix(a.color.blue, b.color.blue), alpha: mix(a.color.alpha, b.color.alpha)
            )
        }
        return last.color
    }
}

extension Canvas {
    /// Fills `path` (points) with `shading`. Each pixel is covered by the fraction of it inside the
    /// path: exactly across a row, over `Canvas.rows` sub-rows down it.
    public func fill(_ path: VectorPath, evenOdd: Bool = false, shading: Shading, opacity: Double = 1) {
        guard opacity > 0 else { return }
        let scale = self.scale
        cover(path, evenOdd: evenOdd) { px, py, coverage in
            let color = shading.color(x: (Double(px) + 0.5) / scale, y: (Double(py) + 0.5) / scale)
            blendPixel(px, py, color, color.alpha * opacity * coverage)
        }
    }

    /// Draws what `draw` draws only where every one of `clips` covers, in proportion to how much of
    /// each pixel they cover.
    public func clipped(to clips: [(path: VectorPath, evenOdd: Bool)], _ draw: () -> Void) {
        guard !clips.isEmpty else { return draw() }
        let saved = mask
        let key = clips.map { ClipKey(path: $0.path, evenOdd: $0.evenOdd) }
        var next: Mask
        if let cached = masks[key] {
            next = cached
        } else {
            // Only where every clip may cover: the intersection of their bounds, in pixels.
            var x0 = 0, y0 = 0, x1 = width, y1 = height
            for clip in clips {
                let b = clip.path.bounds
                x0 = max(x0, Int(floor(b.x * scale))); y0 = max(y0, Int(floor(b.y * scale)))
                x1 = min(x1, Int(ceil((b.x + b.width) * scale))); y1 = min(y1, Int(ceil((b.y + b.height) * scale)))
            }
            next = Mask(x0: x0, y0: y0, width: max(0, x1 - x0), height: max(0, y1 - y0))
            var first = true
            for clip in clips where !next.data.isEmpty {
                var layer = Mask(x0: next.x0, y0: next.y0, width: next.width, height: next.height)
                cover(clip.path, evenOdd: clip.evenOdd) { px, py, coverage in
                    layer.set(px, py, Float(coverage))
                }
                if first {
                    next = layer
                    first = false
                } else {
                    for i in next.data.indices { next.data[i] *= layer.data[i] }
                }
            }
            // A page's items share a few clips (a scroll view's, a card's): keep them for the frame.
            if masks.count > 64 { masks.removeAll() }
            masks[key] = next
        }
        if let saved { next.multiply(by: saved) }
        mask = next
        draw()
        mask = saved
    }

    func cover(_ path: VectorPath, evenOdd: Bool, _ body: (Int, Int, Double) -> Void) {
        Self.cover(path, evenOdd: evenOdd, scale: scale, within: (width, height), body)
    }

    /// How much of each pixel `path` covers, in a picture of `within` pixels at `scale`: exactly
    /// across a row, over `Canvas.rows` sub-rows down it.
    static func cover(
        _ path: VectorPath, evenOdd: Bool, scale: Double, within: (width: Int, height: Int),
        _ body: (Int, Int, Double) -> Void
    ) {
        coverRows(path, evenOdd: evenOdd, scale: scale, within: within) { py, lo, row in
            for i in row.indices where row[i] > 0 { body(lo + i, py, row[i]) }
        }
    }

    /// The same, a row at a time: the row, its first pixel, and how much of each pixel from it on is covered (0 ... 1).
    static func coverRows(
        _ path: VectorPath, evenOdd: Bool, scale: Double, within: (width: Int, height: Int),
        _ body: (Int, Int, UnsafeBufferPointer<Double>) -> Void
    ) {
        let (width, height) = within
        struct Edge {
            var x0, y0, x1, y1: Double
            var winding: Int
        }
        var edges: [Edge] = []
        var minY = Double.infinity, maxY = -Double.infinity
        for polygon in path.polygons {
            for i in polygon.indices {
                let a = polygon[i], b = polygon[(i + 1) % polygon.count]
                let ay = a.y * scale, by = b.y * scale
                guard ay != by else { continue }
                if ay < by {
                    edges.append(Edge(x0: a.x * scale, y0: ay, x1: b.x * scale, y1: by, winding: 1))
                } else {
                    edges.append(Edge(x0: b.x * scale, y0: by, x1: a.x * scale, y1: ay, winding: -1))
                }
                minY = min(minY, ay, by)
                maxY = max(maxY, ay, by)
            }
        }
        guard !edges.isEmpty else { return }
        edges.sort { $0.y0 < $1.y0 }
        let rowStart = max(0, Int(floor(minY))), rowEnd = min(height, Int(ceil(maxY)))
        guard rowStart < rowEnd else { return }
        let sub = Self.rows
        var coverage = [Double](repeating: 0, count: width + 1)
        // Where whole pixels begin and end being covered, by how much: summed once for all of a row's sub-rows.
        var steps = [Double](repeating: 0, count: width + 1)
        var active: [Int] = []
        var next = 0
        var crossings: [(x: Double, winding: Int)] = []
        for py in rowStart..<rowEnd {
            var lo = width, hi = -1
            for s in 0..<sub {
                let y = Double(py) + (Double(s) + 0.5) / Double(sub)
                while next < edges.count, edges[next].y0 <= y {
                    active.append(next)
                    next += 1
                }
                active.removeAll { edges[$0].y1 <= y }
                crossings.removeAll(keepingCapacity: true)
                for e in active where edges[e].y0 <= y {
                    let edge = edges[e]
                    let t = (y - edge.y0) / (edge.y1 - edge.y0)
                    crossings.append((edge.x0 + (edge.x1 - edge.x0) * t, edge.winding))
                }
                crossings.sort { $0.x < $1.x }
                var winding = 0
                for i in crossings.indices.dropLast() {
                    winding += crossings[i].winding
                    let inside = evenOdd ? winding % 2 != 0 : winding != 0
                    guard inside else { continue }
                    let a = max(0, crossings[i].x), b = min(Double(width), crossings[i + 1].x)
                    guard a < b else { continue }
                    let weight = 1 / Double(sub)
                    let ia = Int(a), ib = Int(b)
                    lo = min(lo, ia); hi = max(hi, min(ib, width - 1))
                    if ia == ib {
                        coverage[ia] += (b - a) * weight
                    } else {
                        coverage[ia] += (Double(ia + 1) - a) * weight
                        if ia + 1 < ib { steps[ia + 1] += weight; steps[ib] -= weight }
                        if ib < width { coverage[ib] += (b - Double(ib)) * weight }
                    }
                }
            }
            guard lo <= hi else { continue }
            coverage.withUnsafeMutableBufferPointer { coverage in
                steps.withUnsafeMutableBufferPointer { steps in
                    var whole = 0.0
                    for px in lo...hi {
                        whole += steps[px]
                        coverage[px] = min(1, coverage[px] + whole)
                    }
                    body(py, lo, UnsafeBufferPointer(rebasing: coverage[lo...hi]))
                    // Only what this row touched is cleared for the next.
                    for px in lo...min(hi + 1, width) { coverage[px] = 0; steps[px] = 0 }
                }
            }
        }
    }

    struct ClipKey: Hashable {
        var path: VectorPath
        var evenOdd: Bool
    }

    /// Sub-rows per pixel row in a path fill.
    static let rows = 16
}
