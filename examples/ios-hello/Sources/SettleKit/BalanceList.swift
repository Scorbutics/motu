import SettleLedger
import SwiftUI

/// Stateless: each member's balance from the group's expenses, in the group's order; `me` is marked.
public struct BalanceList: View {
    var members: [Member] = []
    var expenses: [Expense] = []
    var me: String? = nil

    public init(members: [Member] = [], expenses: [Expense] = [], me: String? = nil) {
        self.members = members
        self.expenses = expenses
        self.me = me
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(balances(members, expenses), id: \.member) { b in
                let name = b.member == me ? "\(members.nameOf(b.member)) (you)" : members.nameOf(b.member)
                Text(line(name, b.cents))
                    .foregroundStyle(b.cents > 0 ? Palette.owed : b.cents < 0 ? Palette.owes : .primary)
                    .fontWeight(b.member == me ? .bold : nil)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                Divider().padding(.leading, 16)
            }
        }
    }

    private func line(_ name: String, _ cents: Int) -> String {
        if cents > 0 { return "\(name) is owed \(money(cents))" }
        if cents < 0 { return "\(name) owes \(money(-cents))" }
        return "\(name) is even"
    }
}
