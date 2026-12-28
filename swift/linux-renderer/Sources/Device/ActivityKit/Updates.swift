// An activity's updates, one after another: there is no lock screen here to change one, so each ends without any.
import AppleStubs

extension Activity.ActivityStateUpdates: AsyncSequence {}
extension Activity.ActivityStateUpdates.Iterator: AsyncIteratorProtocol {}
extension Activity.ActivityUpdates: AsyncSequence {}
extension Activity.ActivityUpdates.Iterator: AsyncIteratorProtocol {}
extension Activity.ContentUpdates: AsyncSequence {}
extension Activity.ContentUpdates.Iterator: AsyncIteratorProtocol {}
extension Activity.PushTokenUpdates: AsyncSequence {}
extension Activity.PushTokenUpdates.Iterator: AsyncIteratorProtocol {}
extension Activity.ContentStateUpdates: AsyncSequence {}
extension Activity.ContentStateUpdates.Iterator: AsyncIteratorProtocol {}

extension Activity.ActivityStateUpdates: StubDefault { public static var stubDefault: Self { .init() } }
extension Activity.ActivityStateUpdates.Iterator: StubDefault { public static var stubDefault: Self { .init() } }
extension Activity.ActivityUpdates: StubDefault { public static var stubDefault: Self { .init() } }
extension Activity.ActivityUpdates.Iterator: StubDefault { public static var stubDefault: Self { .init() } }
extension Activity.ContentStateUpdates: StubDefault { public static var stubDefault: Self { .init() } }
extension Activity.ContentStateUpdates.Iterator: StubDefault { public static var stubDefault: Self { .init() } }
extension Activity.ContentUpdates: StubDefault { public static var stubDefault: Self { .init() } }
extension Activity.ContentUpdates.Iterator: StubDefault { public static var stubDefault: Self { .init() } }
extension Activity.PushTokenUpdates: StubDefault { public static var stubDefault: Self { .init() } }
extension Activity.PushTokenUpdates.Iterator: StubDefault { public static var stubDefault: Self { .init() } }
