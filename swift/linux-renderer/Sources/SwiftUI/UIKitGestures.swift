// UIKit's gesture recognizers in SwiftUI (iOS 18), and an ImageRenderer's UIImage, as SwiftUI declares them.
// Status: names only. A recognizer is not made, and its gesture never begins; no image is rendered.
@_spi(Headless) import OpenSwiftUI
import MotuCoreGraphics
import UIKit

@MainActor @preconcurrency public protocol UIGestureRecognizerRepresentable {
    associatedtype UIGestureRecognizerType: UIGestureRecognizer
    associatedtype Coordinator = Void
    typealias Context = UIGestureRecognizerRepresentableContext<Self>
    typealias CoordinateSpaceConverter = UIGestureRecognizerRepresentableCoordinateSpaceConverter
    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator
    func makeUIGestureRecognizer(context: Context) -> UIGestureRecognizerType
    func updateUIGestureRecognizer(_ recognizer: UIGestureRecognizerType, context: Context)
    func handleUIGestureRecognizerAction(_ recognizer: UIGestureRecognizerType, context: Context)
}
extension UIGestureRecognizerRepresentable {
    public func updateUIGestureRecognizer(_ recognizer: UIGestureRecognizerType, context: Context) {}
    public func handleUIGestureRecognizerAction(_ recognizer: UIGestureRecognizerType, context: Context) {}
}
extension UIGestureRecognizerRepresentable where Coordinator == Void {
    public func makeCoordinator(converter: CoordinateSpaceConverter) {}
}

public struct UIGestureRecognizerRepresentableContext<Representable: UIGestureRecognizerRepresentable> {
    public let coordinator: Representable.Coordinator
    public let converter: UIGestureRecognizerRepresentableCoordinateSpaceConverter
}

public struct UIGestureRecognizerRepresentableCoordinateSpaceConverter {
    public var localLocation: CGPoint { .zero }
    public var localVelocity: CGPoint? { nil }
    public var localTranslation: CGPoint? { nil }
    public func convert(globalPoint: CGPoint, to coordinateSpace: some CoordinateSpaceProtocol = .local) -> CGPoint { globalPoint }
    public func location(in coordinateSpace: some CoordinateSpaceProtocol) -> CGPoint { .zero }
    public func velocity(in coordinateSpace: some CoordinateSpaceProtocol) -> CGPoint? { nil }
    public func translation(in coordinateSpace: some CoordinateSpaceProtocol) -> CGPoint? { nil }
}

extension View {
    nonisolated public func gesture(_ representable: some UIGestureRecognizerRepresentable) -> some View { self }
}

extension ImageRenderer {
    /// The view at the size it takes of the one proposed, painted now.
    @MainActor public var uiImage: UIImage? {
        var size = CGSize.zero
        render { taken, _ in size = taken }
        guard size.width > 0, size.height > 0, let data = UIKitPictures.paint?(AnyView(content.frame(width: size.width, height: size.height)), size, scale, isOpaque) else { return nil }
        return CGPicture.image(data, scale: scale).map { UIImage(cgImage: $0, scale: scale, orientation: .up) }
    }
}

// The engine has the text input traits' types for want of a UIKit: here there is one, and they are its.
public typealias UIKeyboardType = UIKit.UIKeyboardType
public typealias UITextAutocapitalizationType = UIKit.UITextAutocapitalizationType
public typealias UITextContentType = UIKit.UITextContentType
extension View {
    nonisolated public func keyboardType(_ type: UIKit.UIKeyboardType) -> some View { _keyboardType(type.rawValue) }
    nonisolated public func autocapitalization(_ style: UIKit.UITextAutocapitalizationType) -> some View { _autocapitalization(style.rawValue) }
    nonisolated public func textContentType(_ textContentType: UIKit.UITextContentType?) -> some View { self }
}
