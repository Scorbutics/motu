import SettleLedger
import SwiftUI

/// The balances screen's ARRANGEMENT only: a title and three places, filled by the caller (BalancesHost
/// fills them with the group's islands; the lagoon, with the same islands from their seeds).
public struct BalancesScreen<Picker: View, Balances: View, Plan: View>: View {
    var title: String
    @ViewBuilder var picker: () -> Picker
    @ViewBuilder var balances: () -> Balances
    @ViewBuilder var plan: () -> Plan

    public init(title: String = "Balances", @ViewBuilder picker: @escaping () -> Picker, @ViewBuilder balances: @escaping () -> Balances, @ViewBuilder plan: @escaping () -> Plan) {
        self.title = title
        self.picker = picker
        self.balances = balances
        self.plan = plan
    }

    public var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    picker()
                    balances()
                    plan()
                }
            }
            .navigationTitle(title)
        }
    }
}

/// The screen as the app runs it: holds the group and who "you" are, and records a payment marked paid.
public struct BalancesHost: View {
    @State private var group: ExpenseGroup
    @State private var me: String? = nil
    @State private var sharing: String? = nil

    public init(group: ExpenseGroup = Sample.group) {
        _group = State(initialValue: group)
    }

    public var body: some View {
        BalancesScreen(title: group.name) {
            YouPicker(members: group.members, me: me, onPick: { me = $0 })
        } balances: {
            BalanceList(members: group.members, expenses: group.expenses, me: me)
        } plan: {
            SettlePlan(members: group.members, expenses: group.expenses, onSettle: { t in
                let repayment = t.asRepayment(id: "r\(group.expenses.count + 1)", day: Sample.today())
                group = ExpenseGroup(name: group.name, members: group.members, expenses: group.expenses + [repayment])
            }, onShare: {
                let lines = settleUp(balances(group.members, group.expenses))
                    .map { "\(group.members.nameOf($0.from)) pays \(group.members.nameOf($0.to)) \(money($0.cents))" }
                sharing = "\(group.name) — to settle up:\n" + lines.joined(separator: "\n")
            })
        }
        .sheet(item: Binding(get: { sharing.map(SharedText.init) }, set: { sharing = $0?.text })) { s in
            ShareLink(item: s.text) { Label("Share how to settle up", systemImage: "square.and.arrow.up") }
                .presentationDetents([.medium])
        }
    }
}

private struct SharedText: Identifiable {
    let text: String
    var id: String { text }
}
