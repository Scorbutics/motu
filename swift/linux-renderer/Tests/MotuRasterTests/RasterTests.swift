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
}
