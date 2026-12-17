import Foundation
import MotuRaster
import MotuSkia
import XCTest

/// The three ways of a Skia surface against MotuRaster's canvas, on the same items: `exact` is
/// MotuRaster's frame to the bit; `draw` (Skia draws on MotuRaster's edges) leaves no channel more than
/// 3/255 apart; `native` (Skia's own antialiasing too) stays close.
final class SkiaTests: XCTestCase {
    private let typefaces = Typefaces()
    private let fonts = FontSource()

    /// Draws `draw` on both surfaces at @3x: (pixels differing at all, a channel more than 32/255
    /// apart, the largest channel difference).
    private func both(
        width: Int = 120, height: Int = 80, mode: SkiaSurface.Mode = .exact, _ draw: (any Surface) -> Void
    ) throws -> (any: Int, far: Int, worst: Int) {
        let raster = Canvas(width: width * 3, height: height * 3, scale: 3)
        let skia = try XCTUnwrap(SkiaSurface(width: width * 3, height: height * 3, scale: 3, mode: mode, typefaces: typefaces))
        draw(raster)
        draw(skia)
        let a = raster.rgb(), b = skia.rgb()
        XCTAssertEqual(a.count, b.count)
        var any = 0, far = 0, worst = 0
        for i in stride(from: 0, to: a.count, by: 3) {
            let d = (0..<3).map { abs(Int(a[i + $0]) - Int(b[i + $0])) }.max()!
            worst = max(worst, d)
            if d > 0 { any += 1 }
            if d > 32 { far += 1 }
        }
        return (any, far, worst)
    }

    private let blue = Shading.solid(RGBA(red: 0.2, green: 0.4, blue: 1))

    private func shapes(_ s: any Surface) {
        s.fill(.rect, x: 3.3, y: 4.1, width: 30.5, height: 20.2, shading: blue, opacity: 1)
        s.fill(.roundedRect(radius: 8), x: 40, y: 4, width: 50, height: 30, shading: blue, opacity: 0.6)
        s.fill(.ellipse, x: 10, y: 40, width: 60, height: 30, shading: .solid(RGBA(red: 1, green: 0, blue: 0, alpha: 0.8)), opacity: 1)
    }

    func testShapesAreMotuRastersToTheBit() throws {
        XCTAssertEqual(try both(shapes).any, 0)
    }

    func testPathsAndClipsAreMotuRastersToTheBit() throws {
        let r = try both { s in
            s.fill(path: "M10 10 L100 12 C110 40 60 70 20 60 Q5 40 10 10 Z", evenOdd: false, shading: blue, opacity: 1)
            s.clipped(to: [(svg: "M50 0 L120 0 L120 80 L50 80 Z", evenOdd: false)]) {
                s.fill(.ellipse, x: 30, y: 20, width: 60, height: 50, shading: .solid(RGBA(red: 0, green: 0.6, blue: 0)), opacity: 1)
            }
        }
        XCTAssertEqual(r.any, 0)
    }

    func testGradientsAreMotuRastersToTheBit() throws {
        let stops = [
            Shading.Stop(location: 0, color: RGBA(red: 1, green: 0, blue: 0)),
            Shading.Stop(location: 0.5, color: RGBA(red: 0, green: 1, blue: 0, alpha: 0.5)),
            Shading.Stop(location: 1, color: RGBA(red: 0, green: 0, blue: 1)),
        ]
        let p = VectorPath.Point.init(x:y:)
        let r = try both(width: 120, height: 120) { s in
            s.fill(.rect, x: 0, y: 0, width: 120, height: 30, shading: .linear(start: p(10, 0), end: p(110, 20), stops: stops), opacity: 1)
            s.fill(.rect, x: 0, y: 30, width: 60, height: 60, shading: .radial(center: p(30, 60), startRadius: 5, endRadius: 25, aspect: 0.7, stops: stops), opacity: 1)
            s.fill(.rect, x: 60, y: 30, width: 60, height: 60, shading: .angular(center: p(90, 60), startAngle: 0.5, endAngle: 5, stops: stops), opacity: 1)
            s.fill(path: "M70 5 L115 5 C115 40 90 25 70 28 Z", evenOdd: false, shading: .linear(start: p(0, 5), end: p(0, 28), stops: stops), opacity: 0.9)
        }
        XCTAssertEqual(r.any, 0)
    }

    func testShadowsAreMotuRastersToTheBit() throws {
        let r = try both { s in
            s.shadow(color: RGBA(red: 0, green: 0, blue: 0, alpha: 0.4), radius: 4, dx: 0, dy: 3, bounds: (20, 20, 80, 40)) { layer in
                layer.fill(.roundedRect(radius: 10), x: 20, y: 20, width: 80, height: 40, shading: .solid(.black), opacity: 1)
            }
            s.fill(.roundedRect(radius: 10), x: 20, y: 20, width: 80, height: 40, shading: .solid(.white), opacity: 1)
        }
        XCTAssertEqual(r.any, 0)
    }

    func testTextIsMotuRastersToTheBit() throws {
        guard fonts.path(italic: false) != nil else { throw XCTSkip("no font file to draw text from") }
        let r = try both(width: 200, height: 40) { s in
            for (i, w) in [0.0, 0.3, 0.62].enumerated() {
                // Overlapping runs: blended in the order they were drawn.
                s.text(TextRun(x: 4.3 + Double(i) * 60, baseline: 24.6, text: "Hamburg", pointSize: 17, weight: w, italic: false, color: .black), font: fonts, opacity: 0.8)
            }
        }
        XCTAssertEqual(r.any, 0)
    }

    /// Skia drawing on MotuRaster's edges: every channel within 3/255 of MotuRaster's.
    func testSkiaDrawingOnMotuRastersEdgesIsWithinThreeLevels() throws {
        let stops = [
            Shading.Stop(location: 0, color: RGBA(red: 1, green: 0, blue: 0)),
            Shading.Stop(location: 1, color: RGBA(red: 0, green: 0, blue: 1, alpha: 0.6)),
        ]
        let p = VectorPath.Point.init(x:y:)
        let r = try both(mode: .draw) { s in
            shapes(s)
            s.fill(path: "M10 10 L100 12 C110 40 60 70 20 60 Q5 40 10 10 Z", evenOdd: false, shading: .linear(start: p(10, 0), end: p(100, 60), stops: stops), opacity: 0.9)
            s.clipped(to: [(svg: "M50 0 L120 0 L120 80 L50 80 Z", evenOdd: false)]) {
                s.fill(.ellipse, x: 30, y: 20, width: 60, height: 50, shading: .radial(center: p(60, 45), startRadius: 2, endRadius: 30, aspect: 0.8, stops: stops), opacity: 1)
            }
            s.shadow(color: RGBA(red: 0, green: 0, blue: 0, alpha: 0.4), radius: 3, dx: 0, dy: 2, bounds: (60, 50, 40, 20)) { layer in
                layer.fill(.roundedRect(radius: 6), x: 60, y: 50, width: 40, height: 20, shading: .solid(.black), opacity: 1)
            }
            if fonts.path(italic: false) != nil {
                s.text(TextRun(x: 4.3, baseline: 76.6, text: "Hamburg", pointSize: 13, weight: 0.3, italic: false, color: .black), font: fonts, opacity: 1)
            }
        }
        XCTAssertEqual(r.far, 0)
        XCTAssertLessThanOrEqual(r.worst, 3, "\(r.any) pixels differ at all")
    }

    /// Skia's own drawing: the same picture within antialiasing.
    func testNativeDrawingIsClose() throws {
        let r = try both(mode: .native, shapes)
        XCTAssertLessThan(Double(r.far) / Double(120 * 80 * 9), 0.005, "\(r.far) pixels more than 32/255 apart")
    }
}
