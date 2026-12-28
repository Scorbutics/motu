// `@UIApplicationDelegateAdaptor` on Linux (declared in AppServices.swift): the app's delegate, made once
// and told the app launched, as iOS does.
internal import CMotuInit
import Foundation
import OpenSwiftUI
import UIKit

/// The app's delegate, launched before the app's body is read (MotuRenderer's `MotuIsland(app:)`).
@MainActor
public protocol _LaunchesApp { func _launch() }

extension UIApplicationDelegateAdaptor: _LaunchesApp {
    public func _launch() { _ = wrappedValue }
}

@MainActor
enum AppDelegates {
    static var launched: [ObjectIdentifier: any UIApplicationDelegate] = [:]

    /// The process has one: an app launches once in it, however often its view is mounted again or its
    /// App value is made again. Made by `make`, else from its type alone (an Objective-C class's `new`).
    static func delegate<D: NSObject & UIApplicationDelegate>(_ type: D.Type, make: (() -> D)? = nil) -> D {
        if let delegate = launched[ObjectIdentifier(D.self)] as? D { return delegate }
        if let delegate = UIApplication.shared.delegate as? D { launched[ObjectIdentifier(D.self)] = delegate; return delegate }
        let delegate = make?() ?? Unmanaged<D>.fromOpaque(motu_nsobject_make(unsafeBitCast(type, to: UnsafeRawPointer.self))).takeRetainedValue()
        launched[ObjectIdentifier(D.self)] = delegate
        UIApplication.shared.delegate = delegate
        let app: any UIApplicationDelegate = delegate
        _ = app.application(UIApplication.shared, willFinishLaunchingWithOptions: nil)
        _ = app.application(UIApplication.shared, didFinishLaunchingWithOptions: nil)
        app.applicationDidBecomeActive(UIApplication.shared)
        return delegate
    }
}
