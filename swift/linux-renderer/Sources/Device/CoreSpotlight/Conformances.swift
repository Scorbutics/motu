// What the interface says a type is, and the generated file leaves out: streams (each ends at once), views (empty ones), and errors that are NSError's.
import AppleAdditions
import Foundation
extension CSSearchQuery.Results.Iterator: AsyncIteratorProtocol {}
extension CSUserQuery.Responses.Iterator: AsyncIteratorProtocol {}
extension CSUserQuery.Suggestions.Iterator: AsyncIteratorProtocol {}
extension CSSearchQueryError: NSErrorBridged {}
extension CSSearchQuery.Results: AsyncSequence {}
extension CSIndexError: NSErrorBridged {}
extension CSUserQuery.Responses: AsyncSequence {}
extension CSUserQuery.Suggestions: AsyncSequence {}
