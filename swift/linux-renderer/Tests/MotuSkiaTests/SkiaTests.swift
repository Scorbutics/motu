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

    /// As Core Graphics numbers the modes: 14 takes the light of what is under it, 1 multiplies, 23 takes away.
    func testADrawingIsBlendedWithWhatIsUnderIt() throws {
        func pixel(_ mode: Int32, on background: RGBA) throws -> [UInt8] {
            let s = try XCTUnwrap(SkiaSurface(width: 4, height: 4, scale: 1, background: background, typefaces: Typefaces()))
            s.blended(mode) { $0.fill(.rect, x: 0, y: 0, width: 4, height: 4, shading: .solid(RGBA(red: 1, green: 0.8, blue: 0)), opacity: 1) }
            return Array(s.rgb().prefix(3))
        }
        XCTAssertEqual(try pixel(14, on: .black), [0, 0, 0])
        XCTAssertEqual(try pixel(0, on: .black), [255, 204, 0])
        XCTAssertEqual(try pixel(1, on: .white), [255, 204, 0])
        XCTAssertEqual(try pixel(23, on: .white), [0, 0, 0])
    }

    /// A large caster's shadow is kept and drawn again: as one blurred on the whole picture (no bounds given), wherever
    /// it is moved, clipped, and drawn once more.
    func testAKeptShadowIsTheOneBlurredInPlace() throws {
        func picture(kept: Bool, x: Double, y: Double, times: Int = 1) throws -> [UInt8] {
            let s = try XCTUnwrap(SkiaSurface(width: 200, height: 200, scale: 3, background: .white, typefaces: Typefaces()))
            for _ in 0 ..< times {
                s.fill(.rect, x: 0, y: 0, width: 200, height: 200, shading: .solid(.white), opacity: 1)
                s.shadow(color: RGBA(red: 0, green: 0, blue: 0, alpha: 0.33), radius: 8, dx: 0, dy: 5, bounds: kept ? (x, y, 80, 100) : (0, 0, 0, 0)) { layer in
                    layer.clipped(to: [(svg: "M\(x) \(y) h80 v100 h-60 z", evenOdd: false)]) {
                        layer.fill(.roundedRect(radius: 12), x: x, y: y, width: 80, height: 100, shading: .solid(.black), opacity: 1)
                    }
                }
            }
            return s.rgb()
        }
        for (x, y) in [(40.0, 40.0), (90.0, 70.0), (150.0, -20.0)] {
            let expected = try picture(kept: false, x: x, y: y)
            for times in [1, 2] {
                let worst = zip(expected, try picture(kept: true, x: x, y: y, times: times)).map { abs(Int($0) - Int($1)) }.max()
                XCTAssertLessThanOrEqual(worst ?? 255, 1, "at \(x), \(y), drawn \(times) times")
            }
        }
    }

    func testAPictureKeepsWhatIsTransparentInIt() throws {
        let s = try XCTUnwrap(SkiaSurface(width: 4, height: 4, scale: 1, background: RGBA(red: 0, green: 0, blue: 0, alpha: 0), typefaces: Typefaces()))
        s.fill(.rect, x: 0, y: 0, width: 2, height: 4, shading: .solid(RGBA(red: 1, green: 0, blue: 0)), opacity: 1)
        let png = [UInt8](try XCTUnwrap(s.picture()))
        // IHDR's colour type: 6 has alpha, 2 has none.
        XCTAssertEqual(png[25], 6)
        XCTAssertEqual(try XCTUnwrap(s.livePNG(x: 0, y: 0, width: 4, height: 4))[25], 2)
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

    // ---- live frames: drawn in bands, over the frame before

    /// A scene with everything a band boundary could cut through: shapes, a gradient path, a clip, a
    /// shadow and text. `shift` moves it, as an animation would.
    private func scene(_ s: any Surface, shift: Double = 0, fonts: FontSource? = nil) {
        let fonts = fonts ?? self.fonts
        let stops = [
            Shading.Stop(location: 0, color: RGBA(red: 1, green: 0, blue: 0)),
            Shading.Stop(location: 1, color: RGBA(red: 0, green: 0, blue: 1, alpha: 0.6)),
        ]
        let p = VectorPath.Point.init(x:y:)
        s.fill(.rect, x: 3.3 + shift, y: 4.1, width: 30.5, height: 50.2, shading: blue, opacity: 1)
        s.fill(path: "M10 10 L100 12 C110 40 60 70 20 60 Q5 40 10 10 Z", evenOdd: false, shading: .linear(start: p(10, 0), end: p(100, 60), stops: stops), opacity: 0.9)
        s.clipped(to: [(svg: "M50 0 L120 0 L120 80 L50 80 Z", evenOdd: false)]) {
            s.fill(.ellipse, x: 30 + shift, y: 20, width: 60, height: 50, shading: .solid(RGBA(red: 0, green: 0.6, blue: 0)), opacity: 1)
        }
        s.shadow(color: RGBA(red: 0, green: 0, blue: 0, alpha: 0.4), radius: 4, dx: 0, dy: 3, bounds: (40 + shift, 30, 40, 30)) { layer in
            layer.fill(.roundedRect(radius: 8), x: 40 + shift, y: 30, width: 40, height: 30, shading: .solid(.black), opacity: 1)
        }
        if fonts.path(italic: false) != nil {
            s.text(TextRun(x: 4.3 + shift, baseline: 40.6, text: "Hamburg", pointSize: 17, weight: 0.3, italic: false, color: .black), font: fonts, opacity: 1)
        }
    }

    /// One picture and its bands of `rows` device rows, each drawing on the picture's pixels.
    private func banded(rows: Int, width: Int = 360, height: Int = 240) throws -> (SkiaSurface, [SkiaSurface]) {
        let picture = try XCTUnwrap(SkiaSurface(width: width, height: height, scale: 3, mode: .native, typefaces: typefaces))
        let bands = try stride(from: 0, to: height, by: rows).map { y in try XCTUnwrap(picture.rows(y: y, height: min(rows, height - y))) }
        return (picture, bands)
    }

    /// Bytes that differ between two pictures, and the rows they are on.
    private func differences(_ a: SkiaSurface, _ b: SkiaSurface) -> (count: Int, rows: Set<Int>) {
        let (x, y) = (a.rgb(), b.rgb())
        XCTAssertEqual(x.count, y.count)
        let at = (0..<min(x.count, y.count)).filter { x[$0] != y[$0] }
        return (at.count, Set(at.map { $0 / (a.width * 3) }))
    }

    /// A picture drawn band by band, each band on its own thread, is the picture drawn whole (a shadow
    /// cast across a cut included), but where a path's antialiased edge crosses a cut: Skia covers a
    /// row next to a clip's edge a little differently. Those rows are a few, by the cuts, and the
    /// pixels a handful, always the same ones.
    func testBandsDrawTheWholePictureButAtTheirSeams() throws {
        let whole = try XCTUnwrap(SkiaSurface(width: 360, height: 240, scale: 3, mode: .native, typefaces: typefaces))
        scene(whole)
        for rows in [37, 64, 100] {
            let (picture, bands) = try banded(rows: rows)
            let fonts = bands.map { _ in FontSource() }
            DispatchQueue.concurrentPerform(iterations: bands.count) { i in scene(bands[i], fonts: fonts[i]) }
            let d = differences(picture, whole)
            XCTAssertLessThan(d.count, 360 * 240 * 3 / 500, "bands of \(rows): \(d.count) bytes differ")
            let seams = stride(from: rows, to: 240, by: rows)
            for row in d.rows {
                XCTAssertTrue(seams.contains { abs($0 - row) <= 8 }, "bands of \(rows): row \(row) differs, away from every cut")
            }
        }
    }

    /// The next frame drawn over the frame before, across what changed and down whole bands, is the
    /// next frame drawn by the bands from nothing, to the bit.
    func testARedrawnFrameIsTheNextFrame() throws {
        let (next, fresh) = try banded(rows: 64)
        for band in fresh { scene(band, shift: 7.5) }
        let (picture, bands) = try banded(rows: 64)
        for band in bands { scene(band) }
        // Everything the move touches: x 0…117 points, before and after (shadow and text included).
        for (i, band) in bands.enumerated() {
            band.redraw(x: 0, y: i * 64, width: 352, height: min(64, 240 - i * 64)) { scene(band, shift: 7.5) }
        }
        XCTAssertEqual(differences(picture, next).count, 0)
    }

    /// A live frame's rectangle is a PNG of that rectangle.
    func testALiveRectangleIsAPNGOfIt() throws {
        let picture = try XCTUnwrap(SkiaSurface(width: 360, height: 240, scale: 3, mode: .native, typefaces: typefaces))
        scene(picture)
        let png = try XCTUnwrap(picture.livePNG(x: 10, y: 133, width: 200, height: 40))
        XCTAssertEqual(Array(png.prefix(8)), [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
        let be = { (i: Int) in png[i...].prefix(4).reduce(0) { $0 << 8 | Int($1) } }
        XCTAssertEqual(be(16), 200)
        XCTAssertEqual(be(20), 40)
        XCTAssertEqual(png[25], 2, "RGB, no alpha: the picture is opaque")
    }

    /// A catalog image's file is drawn stretched to its rect; a template in its colour; an unreadable file
    /// draws nothing; MotuRaster's canvas draws no images.
    func testAnImageFileIsDrawnStretchedToItsRect() throws {
        // 2 × 1 pixels: red, then blue.
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("skia-image-\(getpid()).png")
        try PNG.encode(rgb: [255, 0, 0, 0, 0, 255], width: 2, height: 1).write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        let skia = try XCTUnwrap(SkiaSurface(width: 60, height: 30, scale: 3, mode: .draw, typefaces: typefaces))
        XCTAssertTrue(skia.image(file: file.path, x: 0, y: 0, width: 20, height: 10, tint: nil, opacity: 1))
        let px = skia.rgb()
        func at(_ x: Int, _ y: Int) -> [UInt8] { Array(px[(y * 60 + x) * 3 ..< (y * 60 + x) * 3 + 3]) }
        XCTAssertEqual(at(5, 15), [255, 0, 0])
        XCTAssertEqual(at(55, 15), [0, 0, 255])
        // A template: the image's alpha in the tint.
        let tinted = try XCTUnwrap(SkiaSurface(width: 60, height: 30, scale: 3, mode: .draw, typefaces: typefaces))
        tinted.image(file: file.path, x: 0, y: 0, width: 20, height: 10, tint: RGBA(red: 0, green: 1, blue: 0, alpha: 1), opacity: 1)
        XCTAssertEqual(Array(tinted.rgb()[(15 * 60 + 5) * 3 ..< (15 * 60 + 5) * 3 + 3]), [0, 255, 0])
        XCTAssertFalse(skia.image(file: "/nonexistent.png", x: 0, y: 0, width: 20, height: 10, tint: nil, opacity: 1))
        XCTAssertFalse(Canvas(width: 60, height: 30, scale: 3).image(file: file.path, x: 0, y: 0, width: 20, height: 10, tint: nil, opacity: 1))
    }

    /// A path's fill and its clip under a projection: a card turned to its back (`rotation3DEffect`, 180°) shows
    /// its gradient mirrored (the recording of memorize21, run 52244870549).
    func testWhatIsProjectedIsMovedWithItsEdges() throws {
        let stops = [Shading.Stop(location: 0, color: .black), Shading.Stop(location: 1, color: .white)]
        let across = Shading.linear(start: VectorPath.Point(x: 0, y: 0), end: VectorPath.Point(x: 40, y: 0), stops: stops)
        let s = try XCTUnwrap(SkiaSurface(width: 80, height: 40, scale: 1, mode: .draw, typefaces: typefaces))
        s.projected(by: [-1, 0, 0, 0, 1, 0, 60, 0, 1]) {
            s.clipped(to: [(svg: "M0 0 L40 0 L40 40 L0 40 Z", evenOdd: false)]) {
                s.fill(path: "M0 0 L40 0 L40 30 Q20 40 0 30 Z", evenOdd: false, shading: across, opacity: 1)
            }
        }
        let rgb = s.rgb()
        func red(_ x: Int) -> Int { Int(rgb[(10 * 80 + x) * 3]) }
        XCTAssertEqual(red(10), 255)
        XCTAssertGreaterThan(red(22), 200)
        XCTAssertLessThan(red(57), 60)
        XCTAssertEqual(red(70), 255)
    }

    /// What is placed by a matrix is turned and scaled with it, text included; what follows is not.
    func testWhatIsPlacedIsTurnedAndScaled() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("skia-placed-\(getpid()).png")
        try PNG.encode(rgb: [255, 0, 0, 0, 0, 255], width: 2, height: 1).write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        let skia = try XCTUnwrap(SkiaSurface(width: 60, height: 30, scale: 3, mode: .native, typefaces: typefaces))
        skia.placed(by: [-1, 0, 0, -1, 20, 10]) {
            skia.image(file: file.path, x: 0, y: 0, width: 20, height: 10, tint: nil, opacity: 1)
        }
        let px = skia.rgb()
        XCTAssertEqual(Array(px[(15 * 60 + 5) * 3 ..< (15 * 60 + 5) * 3 + 3]), [0, 0, 255])
        XCTAssertEqual(Array(px[(15 * 60 + 55) * 3 ..< (15 * 60 + 55) * 3 + 3]), [255, 0, 0])

        /// The columns and the rows a letter covers.
        func ink(_ matrix: [Double]?) throws -> (width: Int, height: Int) {
            let s = try XCTUnwrap(SkiaSurface(width: 300, height: 300, scale: 3, mode: .native, typefaces: typefaces))
            let draw = { s.text(TextRun(x: 20, baseline: 40, text: "l", pointSize: 20, weight: 0, italic: false, color: .black, file: nil), font: self.fonts, opacity: 1) }
            if let matrix { s.placed(by: matrix, draw) } else { draw() }
            let rgb = s.rgb()
            let dark = (0 ..< 300 * 300).filter { rgb[$0 * 3] < 128 }
            let (x, y) = (dark.map { $0 % 300 }, dark.map { $0 / 300 })
            return (try XCTUnwrap(x.max()) - x.min()! + 1, try XCTUnwrap(y.max()) - y.min()! + 1)
        }
        let upright = try ink(nil)
        let turned = try ink([0, 1, -1, 0, 80, 20])
        let doubled = try ink([2, 0, 0, 2, 0, 0])
        XCTAssertGreaterThan(upright.height, 3 * upright.width)
        XCTAssertLessThanOrEqual(abs(turned.width - upright.height) + abs(turned.height - upright.width), 3)
        XCTAssertLessThanOrEqual(abs(doubled.height - 2 * upright.height), 3)
    }

    /// A bar's backdrop is the same picture on Skia as on MotuRaster's canvas, clipped as it asks.
    func testABackdropIsTheSameOnBothSurfaces() throws {
        let skia = try XCTUnwrap(SkiaSurface(width: 60, height: 90, scale: 3, mode: .draw, typefaces: typefaces))
        let canvas = Canvas(width: 60, height: 90, scale: 3)
        for surface in [skia, canvas] as [any Surface] {
            surface.fill(.rect, x: 0, y: 10, width: 20, height: 10, shading: .solid(RGBA(red: 1, green: 0.8, blue: 0)), opacity: 1)
            surface.clipped(to: [(svg: "M0 5L10 5L10 30L0 30Z", evenOdd: false)]) {
                surface.backdrop(x: 0, y: 5, width: 20, height: 25, blur: 4, saturation: 1.6, curve: [], opacity: 1)
            }
        }
        let (a, b) = (skia.rgb(), canvas.rgb())
        XCTAssertLessThanOrEqual(zip(a, b).map { abs(Int($0) - Int($1)) }.max() ?? 255, 2)
        XCTAssertEqual(Array(a[(45 * 60 + 50) * 3 ..< (45 * 60 + 50) * 3 + 3]), [255, 204, 0], "outside the clip")
        XCTAssertNotEqual(Array(a[(45 * 60 + 5) * 3 ..< (45 * 60 + 5) * 3 + 3]), [255, 204, 0])
    }

    /// An SVG file (an asset catalog's icon) is drawn at the size asked, not at its own: a 10 by 10 circle at 40.
    func testAnSVGFileIsDrawnAtTheSizeAsked() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).svg")
        try #"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="5" fill="red"/></svg>"#
            .write(to: file, atomically: true, encoding: .utf8)
        defer { try? FileManager.default.removeItem(at: file) }
        let skia = try XCTUnwrap(SkiaSurface(width: 40, height: 40, scale: 1, mode: .native, typefaces: typefaces))
        guard skia.image(file: file.path, x: 0, y: 0, width: 40, height: 40, tint: nil, opacity: 1) else {
            throw XCTSkip("this build's Skia has no SVG module")
        }
        let rgb = skia.rgb()
        func pixel(_ x: Int, _ y: Int) -> [UInt8] { Array(rgb[(y * 40 + x) * 3..<(y * 40 + x) * 3 + 3]) }
        XCTAssertEqual(pixel(20, 20), [255, 0, 0])
        XCTAssertEqual(pixel(37, 20), [255, 0, 0])
        XCTAssertNotEqual(pixel(1, 1), [255, 0, 0])
    }
}
