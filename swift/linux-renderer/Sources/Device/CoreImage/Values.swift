import Foundation
import UIKit

extension CIFilter {
    /// A filter's inputs by name, as key-value coding keeps them. No filter is run: `outputImage` is nil.
    public func setValue(_ value: Any?, forKey key: String) { _stubValues.set("CIFilter.\(key)", value as Any) }
    public func value(forKey key: String) -> Any? { nil }
}
extension CIColor {
    public convenience init(color: UIColor) {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        _ = color.getRed(&r, green: &g, blue: &b, alpha: &a)
        self.init(red: r, green: g, blue: b, alpha: a)
    }
}
extension UIImage {
    /// No image is made of a filter's here.
    public var ciImage: CIImage? { nil }
}
extension CIImage {
    /// The pixels of an image are not read here.
    public convenience init?(image: UIImage) { return nil }
    public convenience init?(image: UIImage, options: [CIImageOption: Any]? = nil) { return nil }
}
