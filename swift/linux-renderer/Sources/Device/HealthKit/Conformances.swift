// What the interface says a type is, and the generated file leaves out: streams (each ends at once), views (empty ones), and errors that are NSError's.
import AppleAdditions
import Foundation
extension HKStatisticsCollectionQueryDescriptor.Results.Iterator: AsyncIteratorProtocol {}
extension HKWorkoutRouteQueryDescriptor.Results.Iterator: AsyncIteratorProtocol {}
extension HKHeartbeatSeriesQueryDescriptor.Results.Iterator: AsyncIteratorProtocol {}
extension HKActivitySummaryQueryDescriptor.Results.Iterator: AsyncIteratorProtocol {}
extension HKElectrocardiogramQueryDescriptor.Results.Iterator: AsyncIteratorProtocol {}
extension HKAnchoredObjectQueryDescriptor.Results.Iterator: AsyncIteratorProtocol {}
extension HKWorkoutEffortRelationshipQueryDescriptor.Results.Iterator: AsyncIteratorProtocol {}
extension HKQuantitySeriesSampleQueryDescriptor.Results.Iterator: AsyncIteratorProtocol {}
extension BufferedAsyncByteIterator: AsyncIteratorProtocol {}
extension HKStatisticsCollectionQueryDescriptor.Results: AsyncSequence {}
extension HKWorkoutRouteQueryDescriptor.Results: AsyncSequence {}
extension HKHeartbeatSeriesQueryDescriptor.Results: AsyncSequence {}
extension HKActivitySummaryQueryDescriptor.Results: AsyncSequence {}
extension HKElectrocardiogramQueryDescriptor.Results: AsyncSequence {}
extension HKAnchoredObjectQueryDescriptor.Results: AsyncSequence {}
extension HKWorkoutEffortRelationshipQueryDescriptor.Results: AsyncSequence {}
extension HKQuantitySeriesSampleQueryDescriptor.Results: AsyncSequence {}
extension HKError: NSErrorBridged {}
