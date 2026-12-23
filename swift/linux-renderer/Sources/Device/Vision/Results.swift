// A request's results, by any request: each kind of request says its own type for them, which a class cannot
// narrow in Swift. A protocol's default gives way to the class's own, and what is read of a plain
// `VNRequest` (a completion handler's argument) is the request's own results.
import AppleStubs

public protocol _VNResults {}
extension VNRequest: _VNResults {}
extension _VNResults where Self: VNRequest {
    public var results: [VNObservation]? { (self as? VNRecognizeTextRequest)?.results }
}
