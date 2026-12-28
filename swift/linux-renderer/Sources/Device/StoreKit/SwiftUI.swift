// StoreKit's part of SwiftUI's environment: `@Environment(\.requestReview)`, recorded as
// SKStoreReviewController's own request is (Behaviour.swift). The action is the generated stub's.
import AppleStubs
import SwiftUI

extension EnvironmentValues {
    @MainActor public var requestReview: RequestReviewAction { RequestReviewAction() }
}

/// (Its `==` and `hash(into:)` are the interface's.)
extension Product: Hashable {}

// What a purchase is signed with: written for each kind of thing signed, and the same for all (there is no store here to sign).
extension VerificationResult {
    public var jwsRepresentation: String { "" }
    public var headerData: Data { Data() }
    public var payloadData: Data { Data() }
    public var signatureData: Data { Data() }
    public var signedData: Data { Data() }
    public var signedDate: Date { Date(timeIntervalSince1970: 0) }
    public var deviceVerification: Data { Data() }
    public var deviceVerificationNonce: UUID { UUID(uuid: (0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)) }
}
