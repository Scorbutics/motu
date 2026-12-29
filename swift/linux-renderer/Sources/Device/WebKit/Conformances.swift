// What the interface says a type is, and the generated file leaves out: streams (each ends at once), views (empty ones), and errors that are NSError's.
import AppleAdditions
import Foundation
extension WKError: NSErrorBridged {}
extension WKWebExtension.Error: NSErrorBridged {}
extension WKWebExtension.DataRecord.Error: NSErrorBridged {}
extension WKWebExtension.MatchPattern.Error: NSErrorBridged {}
extension WKWebExtension.MessagePort.Error: NSErrorBridged {}
extension WKWebExtensionContext.Error: NSErrorBridged {}
