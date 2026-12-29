// What the interface says a type is, and the generated file leaves out: streams (each ends at once), views (empty ones), and errors that are NSError's.
import AppleAdditions
import Foundation
extension AVAssetImageGenerator.Images: AsyncIteratorProtocol {}
extension AVPlayerItemIntegratedTimeline.PeriodicTimes.Iterator: AsyncIteratorProtocol {}
extension AVPlayerItemIntegratedTimeline.BoundaryTimes.Iterator: AsyncIteratorProtocol {}
extension AVMergedMetrics.AsyncIterator: AsyncIteratorProtocol {}
extension AVMetrics.AsyncIterator: AsyncIteratorProtocol {}
extension AVError: NSErrorBridged {}
extension AVPlayerItemIntegratedTimeline.PeriodicTimes: AsyncSequence {}
extension AVPlayerItemIntegratedTimeline.BoundaryTimes: AsyncSequence {}
extension AVMergedMetrics: AsyncSequence {}
extension AVMetrics: AsyncSequence {}
