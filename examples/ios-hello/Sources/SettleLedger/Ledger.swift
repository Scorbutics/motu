// The group's ledger: who is in it, what was spent, and what follows from it: balances and the transfers
// that settle them. Plain Swift with no UI, so the rules are tested directly (LedgerTests) and every
// view draws from the same functions. The same rules as the Android example's Ledger.kt.
//
// Money is in CENTS (Int) everywhere; only `money` turns it into text.

public struct Member: Codable, Hashable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public init(id: String, name: String) {
        self.id = id
        self.name = name
    }
}

/// What an expense is: money spent for the group, or one person paying another back.
public enum ExpenseKind: String, Codable, Sendable {
    case spent = "SPENT"
    case repayment = "REPAYMENT"
}

/// `paidBy` paid `cents` for `title` on `day` (ISO date), shared evenly between `shares` (member ids,
/// the payer included when they had a part). A repayment is one person paying back the one in `shares`.
public struct Expense: Codable, Hashable, Identifiable, Sendable {
    public let id: String
    public let title: String
    public let cents: Int
    public let paidBy: String
    public let shares: [String]
    public let day: String
    public let kind: ExpenseKind

    public init(id: String, title: String, cents: Int, paidBy: String, shares: [String], day: String, kind: ExpenseKind = .spent) {
        self.id = id
        self.title = title
        self.cents = cents
        self.paidBy = paidBy
        self.shares = shares
        self.day = day
        self.kind = kind
    }

    enum CodingKeys: String, CodingKey { case id, title, cents, paidBy, shares, day, kind }

    /// `kind` may be left out, as the sample file does for money spent.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        cents = try c.decode(Int.self, forKey: .cents)
        paidBy = try c.decode(String.self, forKey: .paidBy)
        shares = try c.decode([String].self, forKey: .shares)
        day = try c.decode(String.self, forKey: .day)
        kind = try c.decodeIfPresent(ExpenseKind.self, forKey: .kind) ?? .spent
    }
}

public struct ExpenseGroup: Codable, Hashable, Sendable {
    public let name: String
    public let members: [Member]
    public let expenses: [Expense]
    public init(name: String, members: [Member], expenses: [Expense]) {
        self.name = name
        self.members = members
        self.expenses = expenses
    }
}

/// Where one member stands: positive, the group owes them; negative, they owe the group.
public struct Balance: Hashable, Sendable {
    public let member: String
    public let cents: Int
}

/// One payment of the plan that settles the group.
public struct Transfer: Codable, Hashable, Sendable {
    public let from: String
    public let to: String
    public let cents: Int
    public init(from: String, to: String, cents: Int) {
        self.from = from
        self.to = to
        self.cents = cents
    }
}

/// `total` split between `n` people, to the cent: everyone gets the same, and the cents that do not
/// divide go one each to the first in the list (so €10.00 between 3 is 3.34 + 3.33 + 3.33).
public func splitCents(_ total: Int, _ n: Int) -> [Int] {
    precondition(n > 0, "nobody to split between")
    let base = total / n
    let extra = total % n
    return (0..<n).map { base + ($0 < extra ? 1 : 0) }
}

/// Every member's balance, in the group's order. The balances always add up to zero.
public func balances(_ members: [Member], _ expenses: [Expense]) -> [Balance] {
    var order = members.map(\.id)
    var net = Dictionary(uniqueKeysWithValues: members.map { ($0.id, 0) })
    func add(_ id: String, _ cents: Int) {
        if net[id] == nil { order.append(id) }
        net[id, default: 0] += cents
    }
    for e in expenses where !e.shares.isEmpty {
        add(e.paidBy, e.cents)
        for (who, owed) in zip(e.shares, splitCents(e.cents, e.shares.count)) { add(who, -owed) }
    }
    return order.map { Balance(member: $0, cents: net[$0] ?? 0) }
}

/// The transfers that bring every balance to zero: the one who owes most pays the one owed most, as
/// much as either allows, until nobody is left. Ties go to the group's order, so the plan is the same
/// every time.
public func settleUp(_ balances: [Balance]) -> [Transfer] {
    let order = Dictionary(uniqueKeysWithValues: balances.enumerated().map { ($1.member, $0) })
    var owing = balances.filter { $0.cents < 0 }.map { ($0.member, -$0.cents) }
    var owed = balances.filter { $0.cents > 0 }.map { ($0.member, $0.cents) }
    let byAmount: ((String, Int), (String, Int)) -> Bool = { a, b in
        a.1 != b.1 ? a.1 > b.1 : order[a.0]! < order[b.0]!
    }
    var plan: [Transfer] = []
    while !owing.isEmpty && !owed.isEmpty {
        owing.sort(by: byAmount)
        owed.sort(by: byAmount)
        let (from, debt) = owing[0]
        let (to, credit) = owed[0]
        let paid = min(debt, credit)
        plan.append(Transfer(from: from, to: to, cents: paid))
        if debt == paid { owing.removeFirst() } else { owing[0] = (from, debt - paid) }
        if credit == paid { owed.removeFirst() } else { owed[0] = (to, credit - paid) }
    }
    return plan
}

extension Transfer {
    /// Done: `from` paid `to` back, recorded as an expense of its own.
    public func asRepayment(id: String, day: String) -> Expense {
        Expense(id: id, title: "Repayment", cents: cents, paidBy: from, shares: [to], day: day, kind: .repayment)
    }
}

/// Cents as euros: `€1,234.50`, and `-€3.00` below zero.
public func money(_ cents: Int) -> String {
    let abs = Swift.abs(cents)
    var euros = String(abs / 100)
    var grouped = ""
    while euros.count > 3 {
        grouped = "," + euros.suffix(3) + grouped
        euros.removeLast(3)
    }
    let rest = abs % 100
    return (cents < 0 ? "-" : "") + "€" + euros + grouped + "." + (rest < 10 ? "0" : "") + String(rest)
}

extension Array where Element == Member {
    /// The name a person is shown by; an id nobody has any more shows as itself.
    public func nameOf(_ id: String) -> String {
        first { $0.id == id }?.name ?? id
    }
}
