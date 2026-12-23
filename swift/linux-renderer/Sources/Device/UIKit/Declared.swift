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
