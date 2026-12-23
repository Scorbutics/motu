import Foundation

public struct NSKeyValueObservingOptions: OptionSet, Sendable {
    public let rawValue: UInt
    public init(rawValue: UInt) { self.rawValue = rawValue }
    public static let new = Self(rawValue: 1), old = Self(rawValue: 2), initial = Self(rawValue: 4), prior = Self(rawValue: 8)
}

/// An object's property, observed. LINUX HAS NO KEY-VALUE OBSERVING: the value there is comes (`.initial`), and
/// no change after it.
public protocol KeyValueObservable: NSObject {}
extension NSObject: KeyValueObservable {}
extension KeyValueObservable {
    public func publisher<Value>(for keyPath: KeyPath<Self, Value>, options: NSKeyValueObservingOptions = [.initial, .new]) -> NSObject.KeyValueObservingPublisher<Self, Value> { .init(object: self, keyPath: keyPath, options: options) }
}
extension NSObject {
    public struct KeyValueObservingPublisher<Subject: NSObject, Value>: Publisher {
        public typealias Output = Value
        public typealias Failure = Never
        public let object: Subject, keyPath: KeyPath<Subject, Value>, options: NSKeyValueObservingOptions
        public func receive<S: Subscriber>(subscriber: S) where S.Input == Value, S.Failure == Never {
            let first = options.contains(.initial) ? [object[keyPath: keyPath]] : []
            // Never finished, as an observation is not.
            first.publisher.append(Empty(completeImmediately: false)).receive(subscriber: subscriber)
        }
    }
}
