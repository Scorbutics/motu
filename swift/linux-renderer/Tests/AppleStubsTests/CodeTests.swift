// The QR code Core Image makes (Sources/Device/CoreImage), and what a server sends read line by line (AppleAdditions).
import AppleAdditions
@testable import CoreImage
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import UIKit
import XCTest

final class CodeTests: XCTestCase {
    /// Printed for a reader to check: MOTU_QR=<folder> writes each code as text, a row a line.
    func testACodeIsTheSizeItsBytesNeed() throws {
        let cases: [(String, QRCode.Level, Int)] = [
            ("HELLO", .medium, 21), ("https://example.com/a?b=1", .medium, 25), (String(repeating: "motu ", count: 40), .low, 53),
            (String(repeating: "é", count: 90), .high, 73), (String(repeating: "x", count: 900), .quartile, 133), ("", .low, 21),
        ]
        for (index, (text, level, size)) in cases.enumerated() {
            let code = try XCTUnwrap(QRCode([UInt8](text.utf8), level: level))
            XCTAssertEqual(code.size, size, text)
            if let folder = ProcessInfo.processInfo.environment["MOTU_QR"] {
                try ([text] + code.modules.map { String($0.map { $0 ? "#" : "." }) }).joined(separator: "\n").write(toFile: "\(folder)/\(index).txt", atomically: true, encoding: .utf8)
            }
        }
        XCTAssertNil(QRCode([UInt8](repeating: 0, count: 3000), level: .low))
    }

    func testAFiltersCodeIsColouredAndSized() throws {
        let filter = CIFilter.qrCodeGenerator()
        XCTAssertNil(CIFilter(name: "CIQRCodeGenerator")?.outputImage)
        filter.message = Data("HELLO".utf8); filter.correctionLevel = "M"
        let code = try XCTUnwrap(filter.outputImage)
        XCTAssertEqual(code.extent, CGRect(x: 0, y: 0, width: 23, height: 23))
        let large = code.transformed(by: CGAffineTransform(scaleX: 10, y: 10))
            .applyingFilter("CIFalseColor", parameters: ["inputColor0": CIColor(red: 1, green: 0, blue: 0), "inputColor1": CIColor(red: 0, green: 0, blue: 1)])
        XCTAssertEqual(large.extent, CGRect(x: 0, y: 0, width: 230, height: 230))
        guard case let .modules(rows, dark, light)? = Recipe.of(large)?.content else { return XCTFail("no code") }
        XCTAssertEqual(dark, [1, 0, 0, 1]); XCTAssertEqual(light, [0, 0, 1, 1])
        XCTAssertEqual(rows.count, 23); XCTAssertFalse(rows[0].contains(true)); XCTAssertTrue(rows[1][1])
        // A filter that is not run gives nothing.
        XCTAssertNil(CIFilter(name: "CISepiaTone")?.outputImage)
    }

    func testAnAnswerIsReadLineByLine() async throws {
        let (bytes, _) = try await URLSession.shared.bytes(from: URL(string: "data:text/plain;base64,\(Data("one\n\ntwo\r\nthree".utf8).base64EncodedString())")!)
        var lines: [String] = []
        for try await line in bytes.lines { lines.append(line) }
        XCTAssertEqual(lines, ["one", "two", "three"])
    }
}
