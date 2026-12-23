import AppleAdditions
import Foundation

// What the generated declarations leave out, with no more than its value.

extension UICalendarView.Decoration {
    /// A dot. No calendar view is drawn.
    public static func `default`(color: UIColor? = nil, size: UICalendarView.DecorationSize = .medium) -> UICalendarView.Decoration { UICalendarView.Decoration() }
}

/// One object that is both: optional in each, its window is neither's.
extension UIApplicationDelegate where Self: UIWindowSceneDelegate {
    public var window: UIWindow? { get { nil } set {} }
}

// MARK: - What the generated file leaves out

/// There is no photo library to save to: nothing is written, and the completion selector is not called.
@MainActor @preconcurrency public func UIImageWriteToSavedPhotosAlbum(_ image: UIImage, _ completionTarget: Any?, _ completionSelector: Selector?, _ contextInfo: UnsafeMutableRawPointer?) {}

extension UITargetedDragPreview {
    public func retargetedPreview(with newTarget: UIDragPreviewTarget) -> UITargetedDragPreview {
        UITargetedDragPreview(view: view, parameters: parameters, target: newTarget)
    }
}

/// Who asks to be told of a trait's change by a closure. No trait changes while the app runs.
@MainActor @preconcurrency public protocol _TraitRegistering: AnyObject {}
extension UIView: _TraitRegistering {}
extension UIViewController: _TraitRegistering {}
extension UIPresentationController: _TraitRegistering {}
extension UIWindowScene: _TraitRegistering {}
private final class TraitRegistration: UITraitChangeRegistration {}
extension _TraitRegistering {
    public typealias TraitChangeHandler<Changed> = (Changed, UITraitCollection) -> Void
    @discardableResult public func registerForTraitChanges(_ traits: [UITrait], handler: @escaping TraitChangeHandler<Self>) -> any UITraitChangeRegistration { TraitRegistration() }
}
