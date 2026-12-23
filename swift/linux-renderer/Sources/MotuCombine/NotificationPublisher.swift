#if os(WASI)
import Foundation
import OpenCombine

// Notifications by NAME, which WASI's NotificationCenter does not have (its typed messages only), and
// `publisher(for:object:)` over them, as OpenCombineFoundation has it. A page's module is one thread.
extension NotificationCenter {
    private final class Observers {
        struct Entry { var name: Notification.Name?; weak var object: AnyObject?; var isForAnObject: Bool; var receive: (Notification) -> Void }
        var entries: [Int: Entry] = [:]
        var last = 0
    }
    nonisolated(unsafe) private static var all: [ObjectIdentifier: Observers] = [:]
    private var observers: Observers {
        if let observers = Self.all[ObjectIdentifier(self)] { return observers }
        let observers = Observers()
        Self.all[ObjectIdentifier(self)] = observers
        return observers
    }

    public func post(_ notification: Notification) {
        let object = notification.object as AnyObject?
        // In the order they came; one that an earlier one removes is not told.
        for (id, entry) in observers.entries.sorted(by: { $0.key < $1.key })
        where (entry.name ?? notification.name) == notification.name && (!entry.isForAnObject || (entry.object != nil && entry.object === object)) && observers.entries[id] != nil {
            entry.receive(notification)
        }
    }
    public func post(name: Notification.Name, object: Any?, userInfo: [AnyHashable: Any]? = nil) {
        post(Notification(name: name, object: object, userInfo: userInfo))
    }

    package func observe(_ name: Notification.Name?, _ object: AnyObject?, _ receive: @escaping (Notification) -> Void) -> Int {
        let observers = observers
        observers.last += 1
        observers.entries[observers.last] = .init(name: name, object: object, isForAnObject: object != nil, receive: receive)
        return observers.last
    }
    package func forget(_ id: Int) { observers.entries[id] = nil }

    public struct Publisher: OpenCombine.Publisher {
        public typealias Output = Notification
        public typealias Failure = Never
        public let center: NotificationCenter
        public let name: Notification.Name
        public let object: AnyObject?

        public init(center: NotificationCenter, name: Notification.Name, object: AnyObject? = nil) {
            self.center = center
            self.name = name
            self.object = object
        }

        public func receive<S: Subscriber>(subscriber: S) where S.Failure == Never, S.Input == Notification {
            let posts = PassthroughSubject<Notification, Never>()
            let id = center.observe(name, object) { posts.send($0) }
            posts.handleEvents(receiveCancel: { [center] in center.forget(id) }).receive(subscriber: subscriber)
        }
    }

    public func publisher(for name: Notification.Name, object: AnyObject? = nil) -> Publisher { Publisher(center: self, name: name, object: object) }
}
#endif
