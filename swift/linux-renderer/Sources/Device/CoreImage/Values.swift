import Foundation
import UIKit

extension CIFilter {
    /// A filter's inputs by name, as key-value coding keeps them. The few filters that are run: Behaviour.swift; `outputImage` is nil
    /// for the others.
    public func setValue(_ value: Any?, forKey key: String) { _stubValues.set("CIFilter.\(key)", value as Any) }
    public func value(forKey key: String) -> Any? { key == "outputImage" ? outputImage : _stubValues.get("CIFilter.\(key)", "", nil) }
}
/// CIFilterBuiltins' QR code and the filter it is coloured with.
public protocol CIQRCodeGenerator: CIFilterProtocol, AnyObject {
    var message: Data { get set }
    var correctionLevel: String { get set }
}
public protocol CIFalseColor: CIFilterProtocol, AnyObject {
    var inputImage: CIImage? { get set }
    var color0: CIColor { get set }
    var color1: CIColor { get set }
}
private final class QRCodeFilter: CIFilter, CIQRCodeGenerator {
    override init() { super.init(); name = "CIQRCodeGenerator" }
    var message: Data { get { value(forKey: "inputMessage") as? Data ?? Data() } set { setValue(newValue, forKey: "inputMessage") } }
    var correctionLevel: String { get { value(forKey: "inputCorrectionLevel") as? String ?? "M" } set { setValue(newValue, forKey: "inputCorrectionLevel") } }
}
private final class FalseColorFilter: CIFilter, CIFalseColor {
    override init() { super.init(); name = "CIFalseColor" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var color0: CIColor { get { value(forKey: "inputColor0") as? CIColor ?? CIColor(red: 0.3, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor0") } }
    var color1: CIColor { get { value(forKey: "inputColor1") as? CIColor ?? CIColor(red: 1, green: 0.9, blue: 0.8) } set { setValue(newValue, forKey: "inputColor1") } }
}
extension CIFilter {
    public class func qrCodeGenerator() -> any CIFilter & CIQRCodeGenerator { QRCodeFilter() }
    public class func falseColor() -> any CIFilter & CIFalseColor { FalseColorFilter() }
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
    /// Core Image's image, painted: empty where it is of a filter that is not run.
    public convenience init(ciImage: CIImage) { self.init(ciImage: ciImage, scale: 1, orientation: .up) }
    public convenience init(ciImage: CIImage, scale: CGFloat, orientation: UIImage.Orientation) {
        if let picture = CIContext().createCGImage(ciImage, from: ciImage.extent) { self.init(cgImage: picture, scale: scale, orientation: orientation) } else { self.init() }
    }
}
extension CIImage {
    /// The pixels of an image are not read here.
    public convenience init?(image: UIImage) { return nil }
    public convenience init?(image: UIImage, options: [CIImageOption: Any]? = nil) { return nil }
}
