// `@UIApplicationDelegateAdaptor` on Linux: SwiftUI makes the app's delegate and tells it the app launched.
internal import CMotuInit
import Foundation
import OpenSwiftUI
import UIKit

@MainActor
@propertyWrapper
public struct UIApplicationDelegateAdaptor<Delegate: NSObject & UIApplicationDelegate>: DynamicProperty {
    public init(_: Delegate.Type = Delegate.self) {}

    /// The process has one: an app launches once in it, however often its view is mounted again.
    public var wrappedValue: Delegate { AppDelegates.delegate(Delegate.self) }
}

/// The app's delegate, launched before the app's body is read (MotuRenderer's `MotuIsland(app:)`).
@MainActor
public protocol _LaunchesApp { func _launch() }

extension UIApplicationDelegateAdaptor: _LaunchesApp {
    public func _launch() { _ = wrappedValue }
}

@MainActor
private enum AppDelegates {
    static var launched: [ObjectIdentifier: any UIApplicationDelegate] = [:]

    static func delegate<D: NSObject & UIApplicationDelegate>(_ type: D.Type) -> D {
        if let delegate = launched[ObjectIdentifier(D.self)] as? D { return delegate }
        let delegate = Unmanaged<D>.fromOpaque(motu_nsobject_make(unsafeBitCast(type, to: UnsafeRawPointer.self))).takeRetainedValue()
        launched[ObjectIdentifier(D.self)] = delegate
        _ = delegate.application(.shared, didFinishLaunchingWithOptions: nil)
        delegate.applicationDidBecomeActive(.shared)
        return delegate
    }
}
