// VisionKit, by hand: the live scanner and the document camera. There is no camera here, so scanning is
// unsupported and unavailable, as on an iPhone that cannot, and neither controller ever finds anything.
import AppleAdditions
import Foundation
import UIKit
import Vision

public enum RecognizedItem: Identifiable, Sendable {
    public struct Bounds: Sendable { public var topLeft: CGPoint, topRight: CGPoint, bottomRight: CGPoint, bottomLeft: CGPoint }
    public struct Text: Identifiable, Sendable { public let id: UUID, transcript: String, bounds: Bounds }
    public struct Barcode: Identifiable, Sendable { public let id: UUID, payloadStringValue: String?, bounds: Bounds }
    case text(Text)
    case barcode(Barcode)
    public var id: UUID { switch self { case .text(let t): t.id; case .barcode(let b): b.id } }
    public var bounds: Bounds { switch self { case .text(let t): t.bounds; case .barcode(let b): b.bounds } }
}

@preconcurrency @MainActor public protocol DataScannerViewControllerDelegate: AnyObject {
    func dataScannerDidZoom(_ dataScanner: DataScannerViewController)
    func dataScanner(_ dataScanner: DataScannerViewController, didTapOn item: RecognizedItem)
    func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem])
    func dataScanner(_ dataScanner: DataScannerViewController, didUpdate updatedItems: [RecognizedItem], allItems: [RecognizedItem])
    func dataScanner(_ dataScanner: DataScannerViewController, didRemove removedItems: [RecognizedItem], allItems: [RecognizedItem])
    func dataScanner(_ dataScanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable)
}
extension DataScannerViewControllerDelegate {
    public func dataScannerDidZoom(_ dataScanner: DataScannerViewController) {}
    public func dataScanner(_ dataScanner: DataScannerViewController, didTapOn item: RecognizedItem) {}
    public func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {}
    public func dataScanner(_ dataScanner: DataScannerViewController, didUpdate updatedItems: [RecognizedItem], allItems: [RecognizedItem]) {}
    public func dataScanner(_ dataScanner: DataScannerViewController, didRemove removedItems: [RecognizedItem], allItems: [RecognizedItem]) {}
    public func dataScanner(_ dataScanner: DataScannerViewController, becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {}
}

@preconcurrency @MainActor open class DataScannerViewController: UIViewController {
    public enum ScanningUnavailable: Error, Sendable { case unsupported, cameraRestricted }
    public enum QualityLevel: Sendable { case balanced, fast, accurate }
    public enum TextContentType: Sendable, CaseIterable { case URL, dateTimeDuration, emailAddress, flightNumber, fullStreetAddress, shipmentTrackingNumber, telephoneNumber, currency }
    public struct RecognizedDataType: Hashable, Sendable {
        let kind: String
        public static func text(languages: [String] = [], textContentType: TextContentType? = nil) -> Self { Self(kind: "text \(languages) \(String(describing: textContentType))") }
        public static func barcode(symbologies: [VNBarcodeSymbology] = []) -> Self { Self(kind: "barcode \(symbologies.map(\.rawValue))") }
    }
    public static var isSupported: Bool { false }
    public static var isAvailable: Bool { false }
    public static var supportedTextRecognitionLanguages: [String] { ["en-US"] }
    public weak var delegate: (any DataScannerViewControllerDelegate)?
    public let recognizedDataTypes: Set<RecognizedDataType>, qualityLevel: QualityLevel
    public let recognizesMultipleItems: Bool, isHighFrameRateTrackingEnabled: Bool, isPinchToZoomEnabled: Bool, isGuidanceEnabled: Bool, isHighlightingEnabled: Bool
    public var regionOfInterest: CGRect?
    public var zoomFactor = 1.0
    public var minZoomFactor: Double { 1 }
    public var maxZoomFactor: Double { 1 }
    public let overlayContainerView = UIView()
    public var isScanning: Bool { false }
    public var recognizedItems: AsyncStream<[RecognizedItem]> { AsyncStream { $0.finish() } }
    public init(recognizedDataTypes: Set<RecognizedDataType>, qualityLevel: QualityLevel = .balanced, recognizesMultipleItems: Bool = false, isHighFrameRateTrackingEnabled: Bool = true, isPinchToZoomEnabled: Bool = true, isGuidanceEnabled: Bool = true, isHighlightingEnabled: Bool = false) {
        self.recognizedDataTypes = recognizedDataTypes; self.qualityLevel = qualityLevel; self.recognizesMultipleItems = recognizesMultipleItems
        self.isHighFrameRateTrackingEnabled = isHighFrameRateTrackingEnabled; self.isPinchToZoomEnabled = isPinchToZoomEnabled
        self.isGuidanceEnabled = isGuidanceEnabled; self.isHighlightingEnabled = isHighlightingEnabled
        super.init()
    }
    public required init?(coder: NSCoder) { nil }
    public func startScanning() throws { throw ScanningUnavailable.unsupported }
    public func stopScanning() {}
    public func capturePhoto() async throws -> UIImage { throw ScanningUnavailable.unsupported }
}

@preconcurrency @MainActor public protocol VNDocumentCameraViewControllerDelegate: AnyObject {
    func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan)
    func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController)
    func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: any Error)
}
extension VNDocumentCameraViewControllerDelegate {
    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {}
    public func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {}
    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: any Error) {}
}
@preconcurrency @MainActor open class VNDocumentCameraViewController: UIViewController {
    open class var isSupported: Bool { false }
    public weak var delegate: (any VNDocumentCameraViewControllerDelegate)?
}
/// What the camera scanned: nothing makes one here.
open class VNDocumentCameraScan: NSObject {
    open var title: String { "" }
    open var pageCount: Int { 0 }
    open func imageOfPage(at index: Int) -> UIImage { fatalError("a scan has no page \(index)") }
}
