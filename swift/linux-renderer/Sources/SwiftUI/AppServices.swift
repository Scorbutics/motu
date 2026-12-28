// What SwiftUI offers over the system beside its views, where Linux has no system: the app's delegate,
// the activities it is handed, the files its user picks. Each compiles as on iOS; what happens here is
// said beside it.
public import AppleAdditions
import AppleStubs
public import Foundation
public import MotuCombine
public import Observation
public import OpenSwiftUI
public import UIKit
public import UniformTypeIdentifiers

// MARK: - UIApplicationDelegateAdaptor

/// The app's delegate, made with the app and told that it launched, as iOS does (AppDelegate.swift). It
/// gets no other callback: there is no push, no background, no other scene.
@MainActor
@preconcurrency
@propertyWrapper
public struct UIApplicationDelegateAdaptor<DelegateType: NSObject & UIApplicationDelegate>: DynamicProperty {
    private let made: DelegateType?

    public var wrappedValue: DelegateType { made ?? AppDelegates.delegate(DelegateType.self) }

    /// The type alone, as an app writes it: the delegate is made from it when first asked for (at the
    /// latest when the app launches, before its body is read).
    public init(_ delegateType: DelegateType.Type = DelegateType.self) {
        made = nil
    }

    /// `make`: what objc-free.mjs writes for an app whose delegate is a Swift class, which Linux's NSObject
    /// cannot make from its type alone.
    public init(_ delegateType: DelegateType.Type = DelegateType.self, make: () -> DelegateType) {
        made = withoutActuallyEscaping(make) { AppDelegates.delegate(DelegateType.self, make: $0) }
    }
}

extension UIApplicationDelegateAdaptor where DelegateType: ObservableObject {
    public var projectedValue: ObservedObject<DelegateType>.Wrapper { ObservedObject(wrappedValue: wrappedValue).projectedValue }
}

extension UIApplicationDelegateAdaptor where DelegateType: Observable {
    public var projectedValue: Bindable<DelegateType> { Bindable(wrappedValue) }
}

// MARK: - Activities

extension View {
    /// No activity reaches the app here (no Handoff, no Spotlight, no web link): the action is not called.
    nonisolated public func onContinueUserActivity(_ activityType: String, perform action: @escaping (NSUserActivity) -> Void) -> some View { self }

    /// The activity is advertised to no one: the update is not called.
    nonisolated public func userActivity(_ activityType: String, isActive: Bool = true, _ update: @escaping (NSUserActivity) -> Void) -> some View { self }

    nonisolated public func userActivity<P>(_ activityType: String, element: P?, _ update: @escaping (P, NSUserActivity) -> Void) -> some View { self }
}

// MARK: - Files

extension View {
    /// The files the `files.picked` knob names (paths) are picked at once; without it a browser of what is there opens
    /// (FileBrowser.swift).
    nonisolated public func fileImporter(isPresented: Binding<Bool>, allowedContentTypes: [UTType], allowsMultipleSelection: Bool, onCompletion: @escaping (Result<[URL], any Error>) -> Void) -> some View {
        modifier(FilePicking(isPresented: isPresented, types: allowedContentTypes, multiple: allowsMultipleSelection, done: onCompletion, cancelled: {}))
    }

    nonisolated public func fileImporter(isPresented: Binding<Bool>, allowedContentTypes: [UTType], allowsMultipleSelection: Bool, onCompletion: @escaping (Result<[URL], any Error>) -> Void, onCancellation: @escaping () -> Void) -> some View {
        modifier(FilePicking(isPresented: isPresented, types: allowedContentTypes, multiple: allowsMultipleSelection, done: onCompletion, cancelled: onCancellation))
    }

    nonisolated public func fileImporter(isPresented: Binding<Bool>, allowedContentTypes: [UTType], onCompletion: @escaping (Result<URL, any Error>) -> Void) -> some View {
        modifier(FilePicking(isPresented: isPresented, types: allowedContentTypes, multiple: false, done: { onCompletion($0.map { $0[0] }) }, cancelled: {}))
    }
}

private struct FilePicking: ViewModifier {
    @Binding var isPresented: Bool
    var types: [UTType]
    var multiple: Bool
    var done: (Result<[URL], any Error>) -> Void
    var cancelled: () -> Void
    @State private var isBrowsing = false
    /// Said once the browser is closed, as an app may present something else then.
    @State private var picked: [URL] = []

    func body(content: Content) -> some View {
        content
            .onChange(of: isPresented) { _, presented in if presented { pick() } }
            .onAppear { if isPresented { pick() } }
            .sheet(isPresented: $isBrowsing, onDismiss: { give(picked) }) {
                MotuFileBrowser(types: types, isMany: multiple) { urls in
                    picked = urls
                    isBrowsing = false
                }
            }
    }

    private func pick() {
        let known = Knobs.value("files.picked", default: [String]()).map { URL(fileURLWithPath: $0) }
        picked = []
        guard known.isEmpty else { return give(multiple ? known : Array(known.prefix(1))) }
        isBrowsing = true
    }

    private func give(_ urls: [URL]) {
        Witnesses.record("files", urls.isEmpty ? "asked for a file: cancelled" : "picked \(urls.map(\.lastPathComponent).joined(separator: ", "))")
        isPresented = false
        if urls.isEmpty { cancelled() } else { done(.success(urls)) }
    }
}
