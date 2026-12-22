// StoreKit's part of SwiftUI's environment: `@Environment(\.requestReview)`, recorded as
// SKStoreReviewController's own request is (Behaviour.swift).
import AppleStubs
import SwiftUI

public struct RequestReviewAction: Sendable {
    init() {}
    @MainActor public func callAsFunction() { Behaviour.call("StoreKit.SKStoreReviewController.requestReview()", []) }
}

extension EnvironmentValues {
    public var requestReview: RequestReviewAction { RequestReviewAction() }
}
