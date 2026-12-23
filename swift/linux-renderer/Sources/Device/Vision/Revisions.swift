// The revisions of Vision's requests, by number.
public let VNRequestRevisionUnspecified = 0
public let VNRecognizeTextRequestRevision1 = 1, VNRecognizeTextRequestRevision2 = 2, VNRecognizeTextRequestRevision3 = 3
public let VNDetectFaceRectanglesRequestRevision1 = 1, VNDetectFaceRectanglesRequestRevision2 = 2, VNDetectFaceRectanglesRequestRevision3 = 3
public let VNDetectBarcodesRequestRevision1 = 1, VNDetectBarcodesRequestRevision2 = 2, VNDetectBarcodesRequestRevision3 = 3, VNDetectBarcodesRequestRevision4 = 4

/// A kind of barcode, by Vision's name for it.
public struct VNBarcodeSymbology: Hashable, RawRepresentable, Sendable {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    public static let aztec = Self(rawValue: "VNBarcodeSymbologyAztec"), code39 = Self(rawValue: "VNBarcodeSymbologyCode39"), code93 = Self(rawValue: "VNBarcodeSymbologyCode93")
    public static let code128 = Self(rawValue: "VNBarcodeSymbologyCode128"), dataMatrix = Self(rawValue: "VNBarcodeSymbologyDataMatrix"), ean8 = Self(rawValue: "VNBarcodeSymbologyEAN8")
    public static let ean13 = Self(rawValue: "VNBarcodeSymbologyEAN13"), itf14 = Self(rawValue: "VNBarcodeSymbologyITF14"), pdf417 = Self(rawValue: "VNBarcodeSymbologyPDF417")
    public static let qr = Self(rawValue: "VNBarcodeSymbologyQR"), upce = Self(rawValue: "VNBarcodeSymbologyUPCE"), codabar = Self(rawValue: "VNBarcodeSymbologyCodabar")
}
