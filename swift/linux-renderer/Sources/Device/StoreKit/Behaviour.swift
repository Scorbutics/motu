// StoreKit's stub, beyond its empty values (docs/proposals/ios-apple-stubs.md, kind B).
//
//   knobs  storeKit.canMakePayments (Bool; absent: true, the Simulator's own)
//   records  review requests
//
// Products and purchases come from a StoreKit configuration the Simulator would read: none here,
// so a product list is empty, as the Simulator's is without one. Unverified against the oracle.
import AppleStubs
import Foundation

enum Behaviour {
    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "StoreKit.AppStore.canMakePayments", "StoreKit.SKPaymentQueue.canMakePayments()":
            return Knobs.value("storeKit.canMakePayments", default: true)
        default:
            return nil
        }
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        switch symbol {
        case "StoreKit.SKStoreReviewController.requestReview()", "StoreKit.SKStoreReviewController.requestReview(in:)", "StoreKit.RequestReviewAction.callAsFunction()":
            Witnesses.record("storeKit", "Review requested")
        default:
            break
        }
    }
}
