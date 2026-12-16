import SettleLedger
import SwiftUI

/// Stateless: the fewest payments that settle the group (`settleUp`). Each can be marked paid
/// (`onSettle` with that transfer), and the whole plan shared (`onShare`); both are the host's.
public struct SettlePlan: View {
    var members: [Member] = []
    var expenses: [Expense] = []
    var onSettle: (Transfer) -> Void
    var onShare: () -> Void

    public init(members: [Member] = [], expenses: [Expense] = [], onSettle: @escaping (Transfer) -> Void, onShare: @escaping () -> Void) {
        self.members = members
        self.expenses = expenses
        self.onSettle = onSettle
        self.onShare = onShare
    }

    public var body: some View {
        let plan = settleUp(balances(members, expenses))
        VStack(alignment: .leading, spacing: 0) {
            Text("To settle up")
                .font(.headline)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
            if plan.isEmpty {
                Text("Everyone is settled up").padding(16)
            } else {
                ForEach(plan, id: \.self) { t in
                    let from = members.nameOf(t.from)
                    let to = members.nameOf(t.to)
                    HStack {
                        Text("\(from) pays \(to) \(money(t.cents))")
                        Spacer()
                        Button("Mark paid") { onSettle(t) }
                            .accessibilityLabel("Mark \(from) paying \(to) as done")
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                }
                Button("Share the plan", action: onShare)
                    .buttonStyle(.bordered)
                    .padding(16)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
