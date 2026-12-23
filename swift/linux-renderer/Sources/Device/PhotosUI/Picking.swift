// What a picked photo gives: nothing is picked on Linux, so an item that exists has no data.
import CoreTransferable
import Foundation
import Photos
import UIKit

extension PhotosPickerItem {
    @discardableResult public func loadTransferable<T: Transferable>(type: T.Type, completionHandler: @escaping @Sendable (Result<T?, any Error>) -> Void) -> Progress { completionHandler(.success(nil)); return Progress(totalUnitCount: 0) }
    public func loadTransferable<T: Transferable>(type: T.Type) async throws -> T? { nil }
}
extension PHLivePhoto {
    @discardableResult public class func request(withResourceFileURLs fileURLs: [URL], placeholderImage image: UIImage?, targetSize: CGSize, contentMode: PHImageContentMode, resultHandler: @escaping (PHLivePhoto?, [AnyHashable: Any]) -> Void) -> PHLivePhotoRequestID { resultHandler(nil, [:]); return 0 }
}
