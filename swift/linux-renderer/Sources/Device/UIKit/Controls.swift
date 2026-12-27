// UIKit's target and action: a control keeps who to tell of what (its targets, not held, and its actions), and tells
// them when it says something happened. What motu draws of a control says so (SwiftUI's UIKitPickers); a selector calls
// the method it was written with (AppleAdditions' Selector).
import AppleStubs
import AppleAdditions
import Foundation

@MainActor
enum UIKitControls {
    private struct Listener {
        var target = Weak<AnyObject>(nil)
        /// Whether it was given a target: one that is gone is told nothing, none at all means who responds.
        var selector: Selector?
        var action: UIAction?
        var events: UIControl.Event
    }

    private static func listeners(_ control: UIControl) -> [Listener] { (control._stubValues.stored("UIControl.listeners") as? [Listener]) ?? [] }

    /// Nil: not one of its calls.
    static func call(_ name: Substring, _ a: [Any]) -> Void? {
        guard let control = a.first as? UIControl else { return nil }
        func argument<T>(_ index: Int, _ type: T.Type = T.self) -> T? { a.indices.contains(index) ? a[index] as? T : nil }
        func set(_ new: [Listener]) { control._stubValues.set("UIControl.listeners", new) }
        switch name {
        case "addTarget(_:action:for:)":
            guard let target: Any = argument(1), let selector: Selector = argument(2), let events: UIControl.Event = argument(3) else { return () }
            set(listeners(control) + [Listener(target: Weak(target as AnyObject), selector: selector, events: events)])
        case "removeTarget(_:action:for:)":
            let target = argument(1, Any.self).map { $0 as AnyObject }, selector: Selector? = argument(2)
            guard let events: UIControl.Event = argument(3) else { return () }
            set(listeners(control).compactMap { listener in
                guard listener.selector != nil, target == nil || listener.target.object === target, selector == nil || listener.selector == selector else { return listener }
                var rest = listener
                rest.events.subtract(events)
                return rest.events.isEmpty ? nil : rest
            })
        case "addAction(_:for:)":
            guard let action: UIAction = argument(1), let events: UIControl.Event = argument(2) else { return () }
            set(listeners(control) + [Listener(action: action, events: events)])
        case "removeAction(_:for:)":
            guard let action: UIAction = argument(1) else { return () }
            set(listeners(control).filter { $0.action !== action })
        case "sendActions(for:)":
            guard let events: UIControl.Event = argument(1) else { return () }
            for listener in listeners(control) where !listener.events.isDisjoint(with: events) {
                if let selector = listener.selector, let target = listener.target.object { selector.motuCall(on: target, with: control) }
                if let action = listener.action { perform(action, from: control) }
            }
        case "sendAction(_:to:for:)":
            if let selector: Selector = argument(1), let target: Any = argument(2) { selector.motuCall(on: target, with: control) }
        case "sendAction(_:)":
            if let action: UIAction = argument(1) { perform(action, from: control) }
        default: return nil
        }
        return ()
    }

    private static func perform(_ action: UIAction, from sender: UIControl) {
        action._stubValues.set("UIAction.sender", sender as Any?)
        (action._stubValues.stored("UIAction.handler") as? (UIAction) -> Void)?(action)
    }
}
