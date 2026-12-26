// UIKit's sheet for sharing a record, over CloudKit's own types, which UIKit names and does not import.
import AppleStubs
public import UIKit

extension UICloudSharingController {
    public convenience init(share: CKShare, container: CKContainer) {
        self.init()
        _stubValues.set("UICloudSharingController.share", share)
    }
    public convenience init(preparationHandler: @escaping (UICloudSharingController, @escaping (CKShare?, CKContainer?, (any Error)?) -> Void) -> Void) { self.init() }
    public var share: CKShare? { _stubValues.stored("UICloudSharingController.share") as? CKShare }
}
extension UIScene.ConnectionOptions {
    /// Nobody has shared a record with the app.
    public var cloudKitShareMetadata: CKShare.Metadata? { nil }
}
