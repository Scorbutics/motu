// An activity's updates, one after another: there is no lock screen here to change one, so each ends without any.
extension Activity.ActivityStateUpdates: AsyncSequence {}
extension Activity.ActivityStateUpdates.Iterator: AsyncIteratorProtocol {}
extension Activity.ActivityUpdates: AsyncSequence {}
extension Activity.ActivityUpdates.Iterator: AsyncIteratorProtocol {}
extension Activity.ContentUpdates: AsyncSequence {}
extension Activity.ContentUpdates.Iterator: AsyncIteratorProtocol {}
extension Activity.PushTokenUpdates: AsyncSequence {}
extension Activity.PushTokenUpdates.Iterator: AsyncIteratorProtocol {}
