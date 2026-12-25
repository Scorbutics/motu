import Foundation
@testable import MotuRaster
import XCTest

final class RasterTests: XCTestCase {
    func testDigestsMatchKnownVectors() {
        XCTAssertEqual(Hash.hex(Hash.sha1(Array("abc".utf8))), "a9993e364706816aba3e25717850c26c9cd0d89d")
        XCTAssertEqual(
            Hash.hex(Hash.sha256(Array("abc".utf8))),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        )
        XCTAssertEqual(Hash.hex(Hash.sha256([])), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
        // Two blocks: 56 bytes pad into a second one.
        XCTAssertEqual(
            Hash.hex(Hash.sha256(Array("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq".utf8))),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        )
        // The WebSocket handshake's own example (RFC 6455, 1.3).
        let accept = Data(Hash.sha1(Array("dGhlIHNhbXBsZSBub25jZQ==258EAFA5-E914-47DA-95CA-C5AB0DC85B11".utf8))).base64EncodedString()
        XCTAssertEqual(accept, "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=")
    }

    func testRectsCoverWholeAndPartialPixels() {
        let canvas = Canvas(width: 6, height: 3, scale: 2)
        // 1 point at @2x: pixels 0 and 1 fully, then half a pixel.
        canvas.fill(.rect, x: 0, y: 0, width: 1.25, height: 1, color: .black)
        XCTAssertTrue(canvas.pixel(0, 0) == (0, 0, 0))
        XCTAssertTrue(canvas.pixel(1, 1) == (0, 0, 0))
        XCTAssertTrue(canvas.pixel(2, 0) == (128, 128, 128))
        XCTAssertTrue(canvas.pixel(3, 0) == (255, 255, 255))
        XCTAssertTrue(canvas.pixel(0, 2) == (255, 255, 255))
    }

    func testRoundedRectsLeaveTheirCornersOut() {
        let canvas = Canvas(width: 40, height: 40, scale: 1)
        canvas.fill(.roundedRect(radius: 10), x: 0, y: 0, width: 40, height: 40, color: RGBA(red: 0, green: 0, blue: 1))
        XCTAssertTrue(canvas.pixel(0, 0) == (255, 255, 255))
        XCTAssertTrue(canvas.pixel(20, 20) == (0, 0, 255))
        XCTAssertTrue(canvas.pixel(20, 0) == (0, 0, 255) || canvas.pixel(20, 0).2 == 255)
    }

    func testOpacityBlendsOverWhatIsThere() {
        let canvas = Canvas(width: 1, height: 1, scale: 1)
        canvas.fill(.rect, x: 0, y: 0, width: 1, height: 1, color: RGBA(red: 0, green: 0, blue: 0, alpha: 0.5), opacity: 0.5)
        XCTAssertTrue(canvas.pixel(0, 0) == (191, 191, 191))
    }

    func testPNGHasItsSignatureAndChunks() {
        let canvas = Canvas(width: 3, height: 2, scale: 1)
        let png = [UInt8](canvas.png())
        XCTAssertEqual(Array(png[0..<8]), [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
        XCTAssertEqual(String(decoding: png[12..<16], as: UTF8.self), "IHDR")
        XCTAssertEqual(Array(png[16..<24]), [0, 0, 0, 3, 0, 0, 0, 2])
        XCTAssertEqual(String(decoding: png[(png.count - 8)..<(png.count - 4)], as: UTF8.self), "IEND")
    }

    func testTextIsDrawnWhenAFontExists() throws {
        let fonts = FontSource()
        try XCTSkipIf(fonts.path(italic: false) == nil, "no font file on this machine")
        let canvas = Canvas(width: 120, height: 40, scale: 2)
        canvas.text(TextRun(x: 2, baseline: 15, text: "Hi", pointSize: 17, weight: 0, italic: false, color: .black), font: fonts)
        let inked = (0..<canvas.height).flatMap { y in (0..<canvas.width).map { canvas.pixel($0, y).0 } }.filter { $0 < 128 }
        XCTAssertGreaterThan(inked.count, 20)
    }

    func testCSSWeightsFollowTheEngine() {
        XCTAssertEqual(FontSource.cssWeight(0), 400)
        XCTAssertEqual(FontSource.cssWeight(0.4), 700)
        XCTAssertEqual(FontSource.cssWeight(0.3), 600)
        XCTAssertEqual(FontSource.cssWeight(-1), 100)
    }

    func testPathDataIsReadIntoPolygons() {
        let path = VectorPath(svg: "M0 0 L10 0 L10 -5.5 Z M1 1 L2 1 L2 2 Z")
        XCTAssertEqual(path.polygons.count, 2)
        XCTAssertEqual(path.polygons[0][2], VectorPath.Point(x: 10, y: -5.5))
        let curve = VectorPath(svg: "M0 0 Q10 20 20 0 Z")
        XCTAssertGreaterThan(curve.polygons[0].count, 4)
    }

    func testAPathCoversWhatItEncloses() {
        let canvas = Canvas(width: 20, height: 20, scale: 1)
        // A triangle: its right-angle corner filled, the far corner untouched, the hypotenuse half.
        canvas.fill(VectorPath(svg: "M0 0 L20 0 L0 20 Z"), shading: .solid(.black))
        XCTAssertTrue(canvas.pixel(1, 1) == (0, 0, 0))
        XCTAssertTrue(canvas.pixel(18, 18) == (255, 255, 255))
        let edge = canvas.pixel(10, 9).0
        XCTAssertTrue(edge > 100 && edge < 160, "\(edge)")
    }

    func testWindingDecidesTheHole() {
        let ring = "M0 0 L20 0 L20 20 L0 20 Z M5 5 L15 5 L15 15 L5 15 Z"
        let nonzero = Canvas(width: 20, height: 20, scale: 1)
        nonzero.fill(VectorPath(svg: ring), shading: .solid(.black))
        XCTAssertTrue(nonzero.pixel(10, 10) == (0, 0, 0))
        let evenOdd = Canvas(width: 20, height: 20, scale: 1)
        evenOdd.fill(VectorPath(svg: ring), evenOdd: true, shading: .solid(.black))
        XCTAssertTrue(evenOdd.pixel(10, 10) == (255, 255, 255))
        XCTAssertTrue(evenOdd.pixel(2, 2) == (0, 0, 0))
    }

    func testOverlappingPiecesOfAStrokeDoNotDarkenTwice() {
        let canvas = Canvas(width: 20, height: 20, scale: 1)
        // Two overlapping squares wound the same way, at half opacity: one coat.
        canvas.fill(VectorPath(svg: "M0 0 L12 0 L12 12 L0 12 Z M6 6 L18 6 L18 18 L6 18 Z"), shading: .solid(.black), opacity: 0.5)
        XCTAssertTrue(canvas.pixel(8, 8) == canvas.pixel(2, 2))
    }

    func testAClipKeepsADrawingInside() {
        let canvas = Canvas(width: 20, height: 20, scale: 1)
        canvas.clipped(to: [(VectorPath(svg: "M0 0 L10 0 L10 20 L0 20 Z"), false)]) {
            canvas.fill(.rect, x: 0, y: 0, width: 20, height: 20, color: .black)
        }
        XCTAssertTrue(canvas.pixel(5, 5) == (0, 0, 0))
        XCTAssertTrue(canvas.pixel(15, 5) == (255, 255, 255))
        // Drawing after the clip is not clipped.
        canvas.fill(.rect, x: 15, y: 0, width: 5, height: 5, color: .black)
        XCTAssertTrue(canvas.pixel(17, 2) == (0, 0, 0))
    }

    func testGradientsRunAlongTheirGeometry() {
        let stops = [Shading.Stop(location: 0, color: .black), Shading.Stop(location: 1, color: .white)]
        let linear = Shading.linear(start: .init(x: 0, y: 0), end: .init(x: 0, y: 10), stops: stops)
        XCTAssertEqual(linear.color(x: 3, y: 5).red, 0.5, accuracy: 1e-9)
        XCTAssertEqual(linear.color(x: 3, y: -4).red, 0)
        XCTAssertEqual(linear.color(x: 3, y: 40).red, 1)
        let radial = Shading.radial(center: .init(x: 0, y: 0), startRadius: 0, endRadius: 10, aspect: 2, stops: stops)
        XCTAssertEqual(radial.color(x: 5, y: 0).red, 0.5, accuracy: 1e-9)
        XCTAssertEqual(radial.color(x: 0, y: 10).red, 0.5, accuracy: 1e-9)
        let angular = Shading.angular(center: .init(x: 0, y: 0), startAngle: 0, endAngle: 2 * .pi, stops: stops)
        // A quarter turn clockwise on screen is straight down.
        XCTAssertEqual(angular.color(x: 0, y: 1).red, 0.25, accuracy: 1e-9)
        let canvas = Canvas(width: 10, height: 10, scale: 1)
        canvas.fill(.rect, x: 0, y: 0, width: 10, height: 10, shading: linear)
        XCTAssertLessThan(canvas.pixel(5, 0).0, canvas.pixel(5, 9).0)
    }

    func testAShadowIsTheCastersShapeMovedAndBlurred() {
        let canvas = Canvas(width: 40, height: 40, scale: 1)
        canvas.shadow(color: .black, radius: 2, dx: 0, dy: 10, bounds: (10, 10, 10, 10)) { layer in
            layer.fill(.rect, x: 10, y: 10, width: 10, height: 10, color: .black)
        }
        // Dark where the moved square lies, white where only the caster was, soft at its edge.
        XCTAssertLessThan(canvas.pixel(15, 25).0, 10)
        XCTAssertEqual(canvas.pixel(15, 12).0, 255)
        let edge = canvas.pixel(15, 20).0
        XCTAssertTrue(edge > 60 && edge < 200, "edge \(edge)")
        XCTAssertEqual(canvas.pixel(14, 25).0, canvas.pixel(15, 25).0)
    }

    /// Two halves under a bar: blurred into each other, mirrored at the bar's edges (what is outside does
    /// not reach in), more vivid, and nothing drawn past it.
    func testABackdropBlursWhatIsUnderItAlone() {
        let canvas = Canvas(width: 40, height: 80, scale: 1)
        canvas.fill(.rect, x: 0, y: 0, width: 40, height: 20, color: .black)
        canvas.fill(.rect, x: 0, y: 40, width: 40, height: 20, color: RGBA(red: 1, green: 0.8, blue: 0.8))
        canvas.backdrop(x: 0, y: 20, width: 40, height: 60, blur: 6, saturation: 1, curve: [], opacity: 1)
        XCTAssertTrue(canvas.pixel(10, 19) == (0, 0, 0))
        XCTAssertEqual(canvas.pixel(10, 21).1, 255, "the black rows above the bar do not reach in")
        let edge = canvas.pixel(10, 40).1, middle = canvas.pixel(10, 50).1
        XCTAssertTrue(edge > middle && edge < 250, "the edge between the two is soft: \(edge), \(middle)")
        XCTAssertEqual(canvas.pixel(10, 50).0, 255)
        // Twice as far from its grey.
        let vivid = Canvas(width: 10, height: 10, scale: 1, background: RGBA(red: 0.6, green: 0.5, blue: 0.5))
        vivid.backdrop(x: 0, y: 0, width: 10, height: 10, blur: 6, saturation: 2, curve: [], opacity: 1)
        XCTAssertEqual(Int(vivid.pixel(5, 5).0) - Int(vivid.pixel(5, 5).1), 51, accuracy: 2)
    }
}
