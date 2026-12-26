// What Photos' interface says in UIKit's names. The library here is empty and keeps nothing.
import AppleStubs
import UIKit

extension PHAssetChangeRequest {
    /// Asked of inside performChanges, which is not run here.
    public class func creationRequestForAsset(from image: UIImage) -> Self { _stubMake() as! Self }
}
