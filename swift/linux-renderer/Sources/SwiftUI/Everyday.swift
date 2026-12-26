// What apps write with SwiftUI and UIKit together, and only their two overlays give (docs/ios-app-survey.md, "A hundred apps at once").
import AppleAdditions
import CoreTransferable
import Foundation
import MotuCoreText
import OpenSwiftUI
@_spi(Headless) import OpenSwiftUICore
import UIKit

extension Font {
    /// UIKit's font is Core Text's on iOS, and SwiftUI takes either.
    public init(_ font: UIFont) { self = UIKitCanvas.font(font.motuFace) }
    public init(_ font: MotuCoreText.CTFont) { self = UIKitCanvas.font(font.motuFace) }
}
/// The same where UIKit's font is wanted (Splash returns it as one).
@_disfavoredOverload
public func CTFontCreateWithGraphicsFont(_ graphicsFont: CGFont, _ size: CGFloat, _ matrix: UnsafePointer<CGAffineTransform>?, _ attributes: MotuCoreText.CTFontDescriptor?) -> UIFont {
    UIFont(name: graphicsFont.postScriptName.map { "\($0)" } ?? "", size: size) ?? .systemFont(ofSize: size)
}
extension UIFont { public var _ctFont: MotuCoreText.CTFont { MotuCoreText.CTFont(motuFace) } }

extension AttributedString {
    /// Each run of the string with its font, colours, lines and link.
    public init(_ string: NSAttributedString) {
        self.init()
        string.enumerateAttributes(in: NSRange(location: 0, length: string.length)) { attributes, range, _ in
            var run = AttributedString(string.attributedSubstring(from: range).string)
            if let font = attributes[.font] as? UIFont { run.openSwiftUI.font = Font(font) }
            if let color = attributes[.foregroundColor] as? UIColor { run.openSwiftUI.foregroundColor = Color(uiColor: color) }
            if let color = attributes[.backgroundColor] as? UIColor { run.openSwiftUI.backgroundColor = Color(uiColor: color) }
            if let kern = (attributes[.kern] as? NSNumber)?.doubleValue ?? (attributes[.kern] as? CGFloat).map({ Double($0) }) { run.openSwiftUI.kern = CGFloat(kern) }
            if let line = (attributes[.underlineStyle] as? NSNumber)?.intValue ?? attributes[.underlineStyle] as? Int, line != 0 { run.openSwiftUI.underlineStyle = .single }
            if let line = (attributes[.strikethroughStyle] as? NSNumber)?.intValue ?? attributes[.strikethroughStyle] as? Int, line != 0 { run.openSwiftUI.strikethroughStyle = .single }
            if let link = attributes[.link] as? URL ?? (attributes[.link] as? String).flatMap(URL.init(string:)) { run.link = link }
            append(run)
        }
    }
}

// MARK: - A chart told to VoiceOver

public protocol AXDataAxisDescriptor: AnyObject { var title: String { get set } }
public final class AXNumericDataAxisDescriptor: NSObject, AXDataAxisDescriptor {
    public enum Scale: Int, Sendable { case linear, log10, ln }
    public var title: String, range: ClosedRange<Double>, gridlinePositions: [Double], valueDescriptionProvider: (Double) -> String, scaleType: Scale
    public init(title: String, range: ClosedRange<Double>, gridlinePositions: [Double], valueDescriptionProvider: @escaping (Double) -> String) {
        self.title = title; self.range = range; self.gridlinePositions = gridlinePositions; self.valueDescriptionProvider = valueDescriptionProvider; scaleType = .linear
    }
}
public final class AXCategoricalDataAxisDescriptor: NSObject, AXDataAxisDescriptor {
    public var title: String, categoryOrder: [String]
    public init(title: String, categoryOrder: [String]) { self.title = title; self.categoryOrder = categoryOrder }
}
public final class AXDataPoint: NSObject {
    public enum X { case number(Double), category(String) }
    public let x: X, y: Double?
    public var additionalValues: [Double], label: String?
    public init(x: Double, y: Double?, additionalValues: [Double] = [], label: String? = nil) { self.x = .number(x); self.y = y; self.additionalValues = additionalValues; self.label = label }
    public init(x: String, y: Double?, additionalValues: [Double] = [], label: String? = nil) { self.x = .category(x); self.y = y; self.additionalValues = additionalValues; self.label = label }
}
public final class AXDataSeriesDescriptor: NSObject {
    public var name: String?, isContinuous: Bool, dataPoints: [AXDataPoint]
    public init(name: String?, isContinuous: Bool, dataPoints: [AXDataPoint]) { self.name = name; self.isContinuous = isContinuous; self.dataPoints = dataPoints }
}
public final class AXChartDescriptor: NSObject {
    public var title: String?, summary: String?, xAxis: any AXDataAxisDescriptor, yAxis: AXNumericDataAxisDescriptor?, additionalAxes: [any AXDataAxisDescriptor], series: [AXDataSeriesDescriptor]
    public init(title: String?, summary: String?, xAxis: any AXDataAxisDescriptor, yAxis: AXNumericDataAxisDescriptor?, additionalAxes: [any AXDataAxisDescriptor] = [], series: [AXDataSeriesDescriptor]) {
        self.title = title; self.summary = summary; self.xAxis = xAxis; self.yAxis = yAxis; self.additionalAxes = additionalAxes; self.series = series
    }
}
public protocol AXChartDescriptorRepresentable {
    func makeChartDescriptor() -> AXChartDescriptor
    func updateChartDescriptor(_ descriptor: AXChartDescriptor)
}
extension AXChartDescriptorRepresentable { public func updateChartDescriptor(_ descriptor: AXChartDescriptor) {} }
extension View {
    /// Read by VoiceOver's audio graph alone, which there is none of here: nothing is drawn of it on iOS either.
    nonisolated public func accessibilityChartDescriptor<R: AXChartDescriptorRepresentable>(_ representable: R) -> some View { self }
}
extension UIDocumentPickerViewController {
    public convenience init(forOpeningContentTypes types: [UTType], asCopy: Bool = false) { self.init(documentTypes: types.map(\.identifier), in: asCopy ? .import : .open) }
}

// MARK: - What only VoiceOver reads, or the system draws round the app: nothing here

extension View {
    /// The older name of `statusBarHidden(_:)`.
    nonisolated public func statusBar(hidden: Bool) -> some View { statusBarHidden(hidden) }
    /// The level alone is not kept: what is a heading is so by its trait.
    nonisolated public func accessibilityHeading(_ level: AccessibilityHeadingLevel) -> some View { self }
}
extension UIHostingController {
    /// What the hosted view takes of the size it is offered.
    public func sizeThatFits(in size: CGSize) -> CGSize {
        let renderer = ImageRenderer(content: rootView); var taken = CGSize.zero
        renderer.proposedSize = ProposedViewSize(width: size.width < .greatestFiniteMagnitude ? size.width : nil, height: size.height < .greatestFiniteMagnitude ? size.height : nil)
        renderer.render { size, _ in taken = size }
        return taken
    }
}

/// What VoiceOver is asked to say, or to look at: it is not running here, as on most phones.
public enum AccessibilityNotification {
    public struct Announcement { public init(_ text: String) {}; public init(_ text: AttributedString) {}; public init(_ text: LocalizedStringResource) {}; public func post() {} }
    public struct LayoutChanged { public init(_ element: Any? = nil) {}; public func post() {} }
    public struct ScreenChanged { public init(_ element: Any? = nil) {}; public func post() {} }
    public struct PageScrolled { public init(_ text: String) {}; public func post() {} }
}
