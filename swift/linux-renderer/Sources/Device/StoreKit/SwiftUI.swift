import SwiftUI

extension EnvironmentValues {
    /// Asks for a review; nothing shows here.
    @MainActor public var requestReview: RequestReviewAction { RequestReviewAction() }
}
