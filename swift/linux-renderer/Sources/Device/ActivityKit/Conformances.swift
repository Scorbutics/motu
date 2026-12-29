// What the interface says a type is, and the generated file leaves out: streams (each ends at once), views (empty ones), and errors that are NSError's.
extension ActivityAuthorizationInfo.ActivityEnablementUpdates.Iterator: AsyncIteratorProtocol {}
extension ActivityAuthorizationInfo.FrequentPushEnablementUpdates.Iterator: AsyncIteratorProtocol {}
extension ActivityAuthorizationInfo.ActivityEnablementUpdates: AsyncSequence {}
extension ActivityAuthorizationInfo.FrequentPushEnablementUpdates: AsyncSequence {}
