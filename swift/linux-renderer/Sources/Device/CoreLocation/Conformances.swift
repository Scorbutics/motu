// What the interface says a type is, and the generated file leaves out: streams (each ends at once), views (empty ones), and errors that are NSError's.
import AppleAdditions
import Foundation
extension CLBackgroundActivitySession.Diagnostics.Iterator: AsyncIteratorProtocol {}
extension CLLocationUpdate.Updates.Iterator: AsyncIteratorProtocol {}
extension CLServiceSession.Diagnostics.Iterator: AsyncIteratorProtocol {}
extension CLError: NSErrorBridged {}
extension CLLocationPushServiceError: NSErrorBridged {}
extension CLBackgroundActivitySession.Diagnostics: AsyncSequence {}
extension CLLocationUpdate.Updates: AsyncSequence {}
extension CLServiceSession.Diagnostics: AsyncSequence {}
