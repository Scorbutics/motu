import Foundation
import XCTest
@testable import MotuProtocol

final class SeedTests: XCTestCase {
    struct Member: Codable, Equatable {
        let id: String
        let name: String
    }

    func seed(_ json: String) -> Seed {
        Seed(Nrp.parse(json)!)
    }

    func testDecodesByTheParameterType() throws {
        let s = seed(#"{"members":[{"id":"ana","name":"Ana"}],"count":3}"#)
        let members: [Member] = try s.value("members", or: [])
        XCTAssertEqual(members, [Member(id: "ana", name: "Ana")])
        let count: Int = try s.value("count")
        XCTAssertEqual(count, 3)
    }

    func testTheAppsDefaultWhenNotSent() throws {
        let members: [Member] = try seed("{}").value("members", or: [Member(id: "x", name: "X")])
        XCTAssertEqual(members.map(\.id), ["x"])
    }

    func testNullIsNilForAnOptional() throws {
        let me: String? = try seed(#"{"me":null}"#).value("me", or: "ana")
        XCTAssertNil(me)
        let you: String? = try seed(#"{"me":"ben"}"#).value("me", or: nil)
        XCTAssertEqual(you, "ben")
    }

    func testNullForAValueThatCannotBeNilIsTheAppsDefault() throws {
        let members: [Member] = try seed(#"{"members":null}"#).value("members", or: [Member(id: "x", name: "X")])
        XCTAssertEqual(members.map(\.id), ["x"])
    }

    func testAMissingInputWithoutDefaultIsContradicted() {
        XCTAssertThrowsError(try { let _: Int = try seed("{}").value("count") }()) { error in
            XCTAssertTrue(error is Contradicted)
            XCTAssertTrue("\(error)".contains("'count'"))
        }
    }

    func testAWrongTypeIsContradictedAndSaysWhere() {
        XCTAssertThrowsError(try { let _: [Member] = try seed(#"{"members":[{"id":1}]}"#).value("members", or: []) }()) { error in
            XCTAssertTrue(error is Contradicted, "\(error)")
            XCTAssertTrue("\(error)".contains("members"), "\(error)")
        }
    }

    func testOutputsAreEncodedThroughCodable() throws {
        let detail = Outputs.encode([Member(id: "ana", name: "Ana"), "x", 3, Optional<String>.none as Any])
        let text = Nrp.text(["d": detail])
        XCTAssertEqual(text, #"{"d":[{"id":"ana","name":"Ana"},"x",3,null]}"#)
    }

    func testErrorsKeepTheExitSemantics() {
        XCTAssertEqual(Nrp.errorFor(seq: 4, Contradicted("no"))["code"] as? Int, 1)
        struct Other: Error {}
        XCTAssertEqual(Nrp.errorFor(seq: 4, Other())["code"] as? Int, 2)
    }

    func testTheRecorderWritesOneLinePerAnswer() throws {
        let path = NSTemporaryDirectory() + "motu-rec-\(UUID().uuidString).jsonl"
        let r = Recorder(path: path)
        r.record(conn: 1, request: ["type": "mount", "seq": 1], replies: [["type": "settled", "seq": 1]])
        r.record(conn: 1, request: ["type": "keys", "seq": 2], replies: [])
        let lines = try String(contentsOfFile: path, encoding: .utf8).split(separator: "\n")
        XCTAssertEqual(lines.count, 2)
        XCTAssertEqual(lines[0], #"{"conn":1,"replies":[{"seq":1,"type":"settled"}],"request":{"seq":1,"type":"mount"}}"#)
    }
}
