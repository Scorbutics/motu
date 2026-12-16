import Foundation
import SettleLedger
import SwiftUI

/// The group a first launch starts from: Resources/sample_group.json, the same file as the Android app's.
public enum Sample {
    public static let group: ExpenseGroup = {
        guard let url = Bundle.module.url(forResource: "sample_group", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let group = try? JSONDecoder().decode(ExpenseGroup.self, from: data)
        else { return ExpenseGroup(name: "New group", members: [], expenses: []) }
        return group
    }()

    /// Today, as an ISO date.
    public static func today() -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .iso8601)
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: Date())
    }
}

enum Palette {
    static let owed = Color(red: 0.11, green: 0.49, blue: 0.27)
    static let owes = Color(red: 0.70, green: 0.15, blue: 0.12)
}
