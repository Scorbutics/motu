// UIKit's date picker in SwiftUI, on Linux: drawn as SwiftUI's own, which is UIKit's, in the style and with the parts
// the app asked of it; a countdown as its two wheels. Its targets are told of what a finger chooses.
import Foundation
@_spi(Headless) import OpenSwiftUI
import UIKit

struct UIKitDatePicker: View {
    let picker: UIDatePicker
    let updates: Int
    /// Counts the changes made with a finger: what the view holds is no state of SwiftUI's.
    @State private var changes = 0

    var body: some View {
        let _ = (changes, updates)
        if picker.datePickerMode == .countDownTimer {
            _HeadlessCountDownWheels(
                duration: Binding(get: { picker.countDownDuration }, set: { set("countDownDuration", $0) }),
                minuteInterval: picker.minuteInterval
            )
        } else {
            let date = Binding(get: { picker.date }, set: { set("date", $0) })
            styled(DatePicker(selection: date, in: (picker.minimumDate ?? .distantPast) ... (picker.maximumDate ?? .distantFuture), displayedComponents: parts) { EmptyView() }
                .labelsHidden())
        }
    }

    private var parts: DatePickerComponents {
        switch picker.datePickerMode {
        case .time: .hourAndMinute
        case .dateAndTime: [.date, .hourAndMinute]
        default: .date
        }
    }

    @ViewBuilder
    private func styled(_ view: some View) -> some View {
        switch picker.preferredDatePickerStyle {
        case .wheels: view.datePickerStyle(.wheel)
        case .inline: view.datePickerStyle(.graphical)
        default: view.datePickerStyle(.compact)
        }
    }

    private func set(_ what: String, _ value: Any) {
        picker._stubValues.set("UIDatePicker." + what, value)
        changes += 1
        picker.sendActions(for: .valueChanged)
    }
}
