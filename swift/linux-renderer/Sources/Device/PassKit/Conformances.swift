// What the interface says a type is, and the generated file leaves out: streams (each ends at once), views (empty ones), and errors that are NSError's.
import AppleAdditions
import Foundation
extension PKPassKitError: NSErrorBridged {}
extension PKPaymentError: NSErrorBridged {}
extension PKDisbursementError: NSErrorBridged {}
extension PKAddSecureElementPassError: NSErrorBridged {}
extension PKShareSecureElementPassError: NSErrorBridged {}
extension PKIdentityError: NSErrorBridged {}
