import Foundation
import XCTest
@testable import SettleLedger

final class LedgerTests: XCTestCase {
    let members = [Member(id: "ana", name: "Ana"), Member(id: "ben", name: "Ben"), Member(id: "chloe", name: "Chloé"), Member(id: "dev", name: "Dev")]

    func sample() throws -> ExpenseGroup {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Sources/SettleKit/Resources/sample_group.json")
        return try JSONDecoder().decode(ExpenseGroup.self, from: Data(contentsOf: url))
    }

    func testSplitGivesTheOddCentsToTheFirst() {
        XCTAssertEqual(splitCents(1000, 3), [334, 333, 333])
    }

    func testBalancesAddUpToZero() throws {
        let g = try sample()
        XCTAssertEqual(balances(g.members, g.expenses).map(\.cents).reduce(0, +), 0)
    }

    func testTheSampleWeekend() throws {
        let g = try sample()
        let b = balances(g.members, g.expenses)
        XCTAssertEqual(b.first { $0.member == "ana" }?.cents, 21206)
        XCTAssertEqual(b.first { $0.member == "ben" }?.cents, -9229)
        let plan = settleUp(b)
        XCTAssertEqual(plan.first, Transfer(from: "dev", to: "ana", cents: 9668))
        XCTAssertEqual(plan.count, 3)
    }

    func testMoney() {
        XCTAssertEqual(money(123450), "€1,234.50")
        XCTAssertEqual(money(-300), "-€3.00")
        XCTAssertEqual(money(5), "€0.05")
        XCTAssertEqual(money(123456789), "€1,234,567.89")
    }

    func testAnEvenGroupHasNothingToSettle() {
        XCTAssertEqual(settleUp(balances(members, [])), [])
    }
}
