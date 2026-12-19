// A made-up framework, written for oracle/stubs' tests (motu's, MIT): the shapes a synthesized
// Objective-C interface prints, none of Apple's text.
import Foundation

@available(iOS 2.0, *)
public struct GadgetOptions : OptionSet, @unchecked Sendable {
    public init(rawValue: UInt)
    public static var bright: GadgetOptions { get }
    public static var loud: GadgetOptions { get }
}

@available(iOS 2.0, *)
public enum GadgetStyle : Int, @unchecked Sendable {
    case plain = 0
    case fancy = 1
}

public struct GadgetName : Hashable, Equatable, RawRepresentable, @unchecked Sendable {
    public init(_ rawValue: String)
    public init(rawValue: String)
}
extension GadgetName {
    public static let primary: GadgetName
}

public struct GadgetSpan {
    public init()
    public init(start: CGFloat, length: CGFloat)
    public var start: CGFloat
    public var length: CGFloat
}

@MainActor public protocol GadgetDelegate : NSObjectProtocol {
    @available(iOS 2.0, *)
    optional func gadgetDidFinish(_ gadget: Gadget)
    func gadget(_ gadget: Gadget, shouldTurn angle: CGFloat) -> Bool
}

@available(iOS 2.0, *)
@MainActor open class Gadget : NSObject, NSCoding, NSSecureCoding {
    public init(frame: CGRect)
    public init?(coder: NSCoder)
    open var frame: CGRect
    open var name: String?
    open var style: GadgetStyle
    weak open var delegate: (any GadgetDelegate)?
    open var options: GadgetOptions
    open var isOn: Bool { get }
    open func turn(by angle: CGFloat, animated: Bool)
    open func measure() -> GadgetSpan
    open class var defaultStyle: GadgetStyle { get }
    open var secret: GadgetInternalThing { get }
    open func unused(_ x: Int) -> Int
}

@available(iOS 2.0, *)
@MainActor open class FancyGadget : Gadget {
    public init(frame: CGRect, sparkle: Bool)
    open var sparkle: Bool
    override open func turn(by angle: CGFloat, animated: Bool)
}

open class GadgetInternalThing : NSObject {
    open var hidden: SomeFrameworkWeDoNotHave { get }
}

extension NSString {
    public func gadgetWidth(withFontSize size: CGFloat) -> CGFloat
}
