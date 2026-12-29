// What the interface says a type is, and the generated file leaves out: streams (each ends at once), views (empty ones), and errors that are NSError's.
import AppleAdditions
import Foundation
extension MTLBinaryArchiveError: NSErrorBridged {}
extension MTLCommandBufferError: NSErrorBridged {}
extension MTLCounterSampleBufferError: NSErrorBridged {}
extension MTLDynamicLibraryError: NSErrorBridged {}
extension MTLLibraryError: NSErrorBridged {}
