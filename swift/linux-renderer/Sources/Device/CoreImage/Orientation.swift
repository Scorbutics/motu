// What CoreImage's interface says in ImageIO's names.
import MotuImageIO

extension CIImage {
    public func oriented(_ orientation: CGImagePropertyOrientation) -> CIImage { oriented(forExifOrientation: Int32(orientation.rawValue)) }
    public func orientationTransform(for orientation: CGImagePropertyOrientation) -> CGAffineTransform { orientationTransform(forExifOrientation: Int32(orientation.rawValue)) }
}
