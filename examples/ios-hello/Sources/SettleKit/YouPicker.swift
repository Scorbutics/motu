import SettleLedger
import SwiftUI

/// Stateless: who "you" are in the group (`me`, nil for nobody yet), a new choice through `onPick`.
public struct YouPicker: View {
    var members: [Member] = []
    var me: String? = nil
    var onPick: (String?) -> Void

    public init(members: [Member] = [], me: String? = nil, onPick: @escaping (String?) -> Void) {
        self.members = members
        self.me = me
        self.onPick = onPick
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Who are you?").font(.subheadline).foregroundStyle(.secondary)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    chip("Nobody", selected: me == nil) { onPick(nil) }
                    ForEach(members) { m in
                        chip(m.name, selected: me == m.id) { onPick(m.id) }
                    }
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
    }

    private func chip(_ title: String, selected: Bool, _ action: @escaping () -> Void) -> some View {
        Button(title, action: action)
            .buttonStyle(.bordered)
            .tint(selected ? .accentColor : .secondary)
            .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
