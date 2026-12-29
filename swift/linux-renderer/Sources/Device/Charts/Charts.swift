// Swift Charts, by hand and drawn: marks on numeric, date and category scales, axes, a legend, and the proxy
// apps read positions from. Declared from the framework's public interface; the bodies are motu's (MIT).
// ITS LOOK IS NOT MEASURED AGAINST iOS YET: the sizes and colours in ChartLook are what its documentation
// shows, not what a capture says.
@_exported import AppleAdditions
import Foundation
import SwiftUI

enum ChartLook {
    /// A gradient's colour at `t`, between the stops around it.
    static func color(at t: Double, of gradient: Gradient) -> Color {
        let stops = gradient.stops.sorted { $0.location < $1.location }
        guard let last = stops.last else { return .clear }
        guard let next = stops.firstIndex(where: { Double($0.location) >= t }) else { return last.color }
        guard next > 0 else { return stops[0].color }
        let (a, b) = (stops[next - 1], stops[next]), k = Float((t - Double(a.location)) / Double(b.location - a.location))
        let environment = EnvironmentValues(), from = a.color.resolve(in: environment), to = b.color.resolve(in: environment)
        func mixed(_ part: KeyPath<Color.Resolved, Float>) -> Double { Double(from[keyPath: part] + (to[keyPath: part] - from[keyPath: part]) * k) }
        return Color(.sRGB, red: mixed(\.red), green: mixed(\.green), blue: mixed(\.blue), opacity: mixed(\.opacity))
    }
    static let palette: [Color] = [.blue, .green, .orange, .purple, .red, .cyan, .yellow]
    // As iOS draws them (motu's Twenty, ios-apps run 52254263390): two pixels wide, the ones across the plot whole and the ones
    // up it dashed, on into the row of labels.
    static let grid = Color.gray.opacity(0.4), gridWidth: CGFloat = 2.0 / 3, gridDash: [CGFloat] = [2, 2], label = Color.secondary
    static let labelFont = Font.caption2
    static let labelGap: CGFloat = 4, barShare: CGFloat = 0.7, lineWidth: CGFloat = 2, symbolArea: CGFloat = 50, barCorner: CGFloat = 2, thinBar: CGFloat = 8
    /// The row of labels under the plot; a name over its bar has as much.
    static let labelRow: CGFloat = 17 + 1.0 / 3
}

// MARK: - Values

public protocol Plottable {
    associatedtype PrimitivePlottable: Plottable = Self
    var primitivePlottable: PrimitivePlottable { get }
    init?(primitivePlottable: PrimitivePlottable)
}
extension Plottable where PrimitivePlottable == Self {
    public var primitivePlottable: Self { self }
    public init?(primitivePlottable: Self) { self = primitivePlottable }
}
extension Double: Plottable {}
extension String: Plottable {}
extension Date: Plottable {}
extension Decimal: Plottable {}
extension Float: Plottable {}
extension CGFloat: Plottable {}
extension Int: Plottable {}
extension Int64: Plottable {}
extension Int32: Plottable {}
extension Int16: Plottable {}
extension Int8: Plottable {}
extension UInt: Plottable {}
extension UInt64: Plottable {}
extension UInt32: Plottable {}
extension UInt16: Plottable {}
extension UInt8: Plottable {}
extension Plottable where Self: RawRepresentable, RawValue: Plottable {
    public var primitivePlottable: RawValue { rawValue }
    public init?(primitivePlottable: RawValue) { self.init(rawValue: primitivePlottable) }
}

/// A value on a scale: a number, a time, or a name.
enum Datum: Hashable {
    case number(Double), date(Double), category(String)
    init(_ value: any Plottable) {
        func primitive(_ v: any Plottable) -> Any { let p: any Plottable = v.primitivePlottable; return type(of: p) == type(of: v) ? v : primitive(p) }
        switch primitive(value) {
        case let v as String: self = .category(v)
        case let v as Date: self = .date(v.timeIntervalSinceReferenceDate)
        case let v as Double: self = .number(v)
        case let v as CGFloat: self = .number(Double(v))
        case let v as Float: self = .number(Double(v))
        case let v as Decimal: self = .number(NSDecimalNumber(decimal: v).doubleValue)
        case let v as any BinaryInteger: self = .number(Double(v))
        default: self = .category("\(value)")
        }
    }
    var amount: Double? { switch self { case .number(let v), .date(let v): v; case .category: nil } }
    func `as`<P: Plottable>(_: P.Type) -> P? {
        func value<Q: Plottable>(_: Q.Type) -> Q? {
            if Q.PrimitivePlottable.self != Q.self { return value(Q.PrimitivePlottable.self).flatMap(Q.init(primitivePlottable:)) }
            let raw: Any? = switch self {
            case .category(let s): s
            case .date(let t): Date(timeIntervalSinceReferenceDate: t)
            case .number(let v): switch Q.self { case is Double.Type: v; case is CGFloat.Type: CGFloat(v); case is Float.Type: Float(v); case is Decimal.Type: Decimal(v)
                case let i as any BinaryInteger.Type: v.isFinite ? i.init(exactly: v.rounded()) : nil
                default: nil }
            }
            return raw as? Q
        }
        return value(P.self)
    }
}

public struct PlottableValue<Value: Plottable> {
    let label: Text, value: Value, end: Value?
    init(_ label: Text, _ value: Value, end: Value? = nil) { self.label = label; self.value = value; self.end = end }
    public static func value(_ labelKey: LocalizedStringKey, _ value: Value) -> PlottableValue<Value> { Self(Text(labelKey), value) }
    public static func value(_ label: Text, _ value: Value) -> PlottableValue<Value> { Self(label, value) }
    @_disfavoredOverload public static func value<S: StringProtocol>(_ label: S, _ value: Value) -> PlottableValue<Value> { Self(Text(label), value) }
    var from: Datum { Datum(value) }
    var to: Datum? { end.map { Datum($0) } }
}
extension PlottableValue where Value == Date {
    private static func bin(_ value: Date, _ unit: Calendar.Component, _ calendar: Calendar?) -> (Date, Date) { let i = (calendar ?? .current).dateInterval(of: unit, for: value); return (i?.start ?? value, i?.end ?? value) }
    public static func value(_ labelKey: LocalizedStringKey, _ value: Date, unit: Calendar.Component, calendar: Calendar? = nil) -> PlottableValue<Date> { let b = bin(value, unit, calendar); return Self(Text(labelKey), b.0, end: b.1) }
    @_disfavoredOverload public static func value<S: StringProtocol>(_ label: S, _ value: Date, unit: Calendar.Component, calendar: Calendar? = nil) -> PlottableValue<Date> { let b = bin(value, unit, calendar); return Self(Text(label), b.0, end: b.1) }
}
extension PlottableValue where Value: BinaryFloatingPoint {
    public static func value(_ labelKey: LocalizedStringKey, _ range: Range<Value>) -> PlottableValue<Value> { Self(Text(labelKey), range.lowerBound, end: range.upperBound) }
}

// MARK: - Marks

public struct MarkDimension: ExpressibleByFloatLiteral, ExpressibleByIntegerLiteral, Sendable {
    enum Size { case automatic, fixed(CGFloat), inset(CGFloat), ratio(CGFloat) }
    let size: Size
    public init(floatLiteral value: Double) { size = .fixed(value) }
    public init(integerLiteral value: Int) { size = .fixed(CGFloat(value)) }
    init(_ size: Size) { self.size = size }
    public static var automatic: Self { Self(.automatic) }
    public static func fixed(_ v: CGFloat) -> Self { Self(.fixed(v)) }
    public static func inset(_ v: CGFloat) -> Self { Self(.inset(v)) }
    public static func ratio(_ v: CGFloat) -> Self { Self(.ratio(v)) }
    func length(of full: CGFloat, automatic: CGFloat) -> CGFloat { switch size { case .automatic: automatic; case .fixed(let v): v; case .inset(let v): max(0, full - 2 * v); case .ratio(let v): full * v } }
}
public struct MarkStackingMethod: Sendable {
    enum Kind { case standard, normalized, center, unstacked }
    let kind: Kind
    public static var standard: Self { Self(kind: .standard) }
    public static var normalized: Self { Self(kind: .normalized) }
    public static var center: Self { Self(kind: .center) }
    public static var unstacked: Self { Self(kind: .unstacked) }
}
public struct InterpolationMethod: Sendable {
    enum Kind { case linear, monotone, smooth, stepStart, stepCenter, stepEnd }
    let kind: Kind
    public static var linear: Self { Self(kind: .linear) }
    public static var monotone: Self { Self(kind: .monotone) }
    public static var catmullRom: Self { Self(kind: .smooth) }
    public static var cardinal: Self { Self(kind: .smooth) }
    public static func catmullRom(alpha: CGFloat) -> Self { Self(kind: .smooth) }
    public static func cardinal(tension: CGFloat) -> Self { Self(kind: .smooth) }
    public static var stepStart: Self { Self(kind: .stepStart) }
    public static var stepCenter: Self { Self(kind: .stepCenter) }
    public static var stepEnd: Self { Self(kind: .stepEnd) }
}

public protocol ChartSymbolShape: Shape { var perceptualUnitRect: CGRect { get } }
public struct BasicChartSymbolShape: ChartSymbolShape {
    enum Kind { case circle, square, triangle, diamond, pentagon, plus, cross, asterisk }
    let kind: Kind
    public var perceptualUnitRect: CGRect { CGRect(x: 0, y: 0, width: 1, height: 1) }
    public func path(in r: CGRect) -> Path {
        func polygon(_ n: Int) -> Path { Path { p in for i in 0..<n { let a = -Double.pi / 2 + 2 * .pi * Double(i) / Double(n); let q = CGPoint(x: r.midX + r.width / 2 * cos(a), y: r.midY + r.height / 2 * sin(a)); i == 0 ? p.move(to: q) : p.addLine(to: q) }; p.closeSubpath() } }
        func bars(_ angles: [Double]) -> Path { Path { p in for a in angles { let w = r.width * 0.15, d = CGPoint(x: cos(a) * r.width / 2, y: sin(a) * r.height / 2), n = CGPoint(x: -sin(a) * w, y: cos(a) * w)
            p.move(to: CGPoint(x: r.midX - d.x - n.x, y: r.midY - d.y - n.y)); p.addLine(to: CGPoint(x: r.midX + d.x - n.x, y: r.midY + d.y - n.y)); p.addLine(to: CGPoint(x: r.midX + d.x + n.x, y: r.midY + d.y + n.y)); p.addLine(to: CGPoint(x: r.midX - d.x + n.x, y: r.midY - d.y + n.y)); p.closeSubpath() } } }
        return switch kind { case .circle: Path(ellipseIn: r); case .square: Path(r.insetBy(dx: r.width * 0.06, dy: r.height * 0.06)); case .triangle: polygon(3); case .diamond: polygon(4); case .pentagon: polygon(5)
        case .plus: bars([0, .pi / 2]); case .cross: bars([.pi / 4, .pi * 3 / 4]); case .asterisk: bars([.pi / 2, .pi / 6, .pi * 5 / 6]) }
    }
}
extension ChartSymbolShape where Self == BasicChartSymbolShape {
    public static var circle: Self { Self(kind: .circle) }
    public static var square: Self { Self(kind: .square) }
    public static var triangle: Self { Self(kind: .triangle) }
    public static var diamond: Self { Self(kind: .diamond) }
    public static var pentagon: Self { Self(kind: .pentagon) }
    public static var plus: Self { Self(kind: .plus) }
    public static var cross: Self { Self(kind: .cross) }
    public static var asterisk: Self { Self(kind: .asterisk) }
}
private let symbols: [BasicChartSymbolShape.Kind] = [.circle, .square, .triangle, .diamond, .pentagon, .plus, .cross, .asterisk]

public enum AnnotationPosition: Sendable { case automatic, overlay, top, bottom, leading, trailing, topLeading, topTrailing, bottomLeading, bottomTrailing }
public struct AnnotationContext { public let targetSize: CGSize }
public struct AnnotationOverflowResolution: Sendable {
    public struct Strategy: Sendable { public static var automatic: Self { Self() }; public static var disabled: Self { Self() }; public static var fit: Self { Self() }; public static var padScale: Self { Self() }; public struct Boundary: Sendable { public static var automatic: Self { Self() }; public static var plot: Self { Self() }; public static var chart: Self { Self() } }; public static func fit(to boundary: Boundary) -> Self { Self() } }
    public static var automatic: Self { Self() }
    public init(x: Strategy = .automatic, y: Strategy = .automatic) {}
}

/// One mark, its values not yet on a scale.
public struct _Mark {
    enum Kind { case line, area, bar, point, rule, rectangle, sector }
    struct Channel { var from: Datum, to: Datum?; var bin: Bool }
    struct Note { let position: AnnotationPosition, alignment: Alignment, spacing: CGFloat, content: (CGSize) -> AnyView }
    var kind: Kind
    var x: Channel?, y: Channel?
    var width = MarkDimension.automatic, height = MarkDimension.automatic, stacking = MarkStackingMethod.standard
    var inner = MarkDimension.automatic, outer = MarkDimension.automatic, angularInset: CGFloat = 0
    var series: String?, style: AnyShapeStyle?, by: String?, symbolBy: String?, positionBy: String?
    var line: StrokeStyle?, interpolation: InterpolationMethod?, corner: CGFloat?, opacity = 1.0, area: CGFloat?, symbol: ((CGRect) -> Path)?, symbolView: AnyView?
    var offset = CGSize.zero, notes: [Note] = [], hidden = false, blur: CGFloat = 0, isRoundEnded = false, /** Set from zero, or from what it stands on. */ isStacked = false
    init(_ kind: Kind, x: Channel?, y: Channel?) { self.kind = kind; self.x = x; self.y = y }
    /// Marks joined by one line.
    var group: String { [series, by, symbolBy].compactMap { $0 }.joined(separator: "\u{1}") }
}
private func channel<V: Plottable>(_ v: PlottableValue<V>) -> _Mark.Channel { _Mark.Channel(from: v.from, to: v.to, bin: v.end != nil) }
private func channel<V: Plottable>(_ a: PlottableValue<V>, _ b: PlottableValue<V>) -> _Mark.Channel { _Mark.Channel(from: a.from, to: b.from, bin: false) }

@preconcurrency @MainActor public protocol ChartContent {
    associatedtype Body: ChartContent
    @ChartContentBuilder var body: Body { get }
    func _marks() -> [_Mark]
}
extension ChartContent { public func _marks() -> [_Mark] { body._marks() } }
extension Never: ChartContent { public func _marks() -> [_Mark] { [] } }
/// Content that is its marks.
@preconcurrency @MainActor public protocol _PrimitiveChartContent: ChartContent where Body == Never {}
extension _PrimitiveChartContent { public var body: Never { fatalError("a mark has no body") } }

public struct _Marks: _PrimitiveChartContent { let marks: [_Mark]; public func _marks() -> [_Mark] { marks } }
public struct EmptyChartContent: _PrimitiveChartContent { nonisolated public init() {}; public func _marks() -> [_Mark] { [] } }
public struct AnyChartContent: _PrimitiveChartContent { let content: any ChartContent; public init(_ content: any ChartContent) { self.content = content }; public init<C: ChartContent>(erasing content: C) { self.content = content }; public func _marks() -> [_Mark] { content._marks() } }
public struct BuilderConditional<TrueContent, FalseContent> { enum Side { case yes(TrueContent), no(FalseContent) }; let side: Side }
extension BuilderConditional: ChartContent where TrueContent: ChartContent, FalseContent: ChartContent {
    public var body: Never { fatalError("a condition has no body") }
    public func _marks() -> [_Mark] { switch side { case .yes(let c): c._marks(); case .no(let c): c._marks() } }
}
extension Optional: ChartContent where Wrapped: ChartContent {
    public var body: Never { fatalError("an optional has no body") }
    public func _marks() -> [_Mark] { self?._marks() ?? [] }
}
extension ForEach: ChartContent where Content: ChartContent {
    public var body: Never { fatalError("ForEach has no body") }
    public func _marks() -> [_Mark] { data.flatMap { content($0)._marks() } }
}
extension ForEach where Content: ChartContent {
    public init(_ data: Data, @ChartContentBuilder content: @escaping (Data.Element) -> Content) where ID == Data.Element.ID, Data.Element: Identifiable { self.init(_data: data, id: \.id, content: content) }
    public init(_ data: Data, id: KeyPath<Data.Element, ID>, @ChartContentBuilder content: @escaping (Data.Element) -> Content) { self.init(_data: data, id: id, content: content) }
    public init(_ data: Range<Int>, @ChartContentBuilder content: @escaping (Int) -> Content) where Data == Range<Int>, ID == Int { self.init(_data: data, id: \.self, content: content) }
}
extension Group: ChartContent where Content: ChartContent {
    public var body: Never { fatalError("Group has no body") }
    public func _marks() -> [_Mark] { [] }
}

@resultBuilder public struct ChartContentBuilder {
    public static func buildExpression<C: ChartContent>(_ content: C) -> C { content }
    public static func buildBlock() -> EmptyChartContent { EmptyChartContent() }
    public static func buildPartialBlock<C: ChartContent>(first: C) -> C { first }
    public static func buildPartialBlock<A: ChartContent, B: ChartContent>(accumulated: A, next: B) -> _ChartPair<A, B> { _ChartPair(a: accumulated, b: next) }
    public static func buildIf<C: ChartContent>(_ content: C?) -> C? { content }
    public static func buildEither<T: ChartContent, F: ChartContent>(first: T) -> BuilderConditional<T, F> { BuilderConditional(side: .yes(first)) }
    public static func buildEither<T: ChartContent, F: ChartContent>(second: F) -> BuilderConditional<T, F> { BuilderConditional(side: .no(second)) }
    public static func buildLimitedAvailability(_ content: any ChartContent) -> AnyChartContent { AnyChartContent(content) }
}
public struct _ChartPair<A: ChartContent, B: ChartContent>: _PrimitiveChartContent { let a: A, b: B; public func _marks() -> [_Mark] { a._marks() + b._marks() } }

public struct LineMark: _PrimitiveChartContent {
    let mark: _Mark
    public func _marks() -> [_Mark] { [mark] }
    nonisolated public init<X: Plottable, Y: Plottable>(x: PlottableValue<X>, y: PlottableValue<Y>) { mark = _Mark(.line, x: channel(x), y: channel(y)) }
    nonisolated public init<X: Plottable, Y: Plottable, S: Plottable>(x: PlottableValue<X>, y: PlottableValue<Y>, series: PlottableValue<S>) { var m = _Mark(.line, x: channel(x), y: channel(y)); m.series = "\(series.from)"; mark = m }
}
public struct AreaMark: _PrimitiveChartContent {
    let mark: _Mark
    public func _marks() -> [_Mark] { [mark] }
    nonisolated public init<X: Plottable, Y: Plottable>(x: PlottableValue<X>, y: PlottableValue<Y>, stacking: MarkStackingMethod = .standard) { var m = _Mark(.area, x: channel(x), y: channel(y)); m.stacking = stacking; mark = m }
    nonisolated public init<X: Plottable, Y: Plottable, S: Plottable>(x: PlottableValue<X>, y: PlottableValue<Y>, series: PlottableValue<S>, stacking: MarkStackingMethod = .standard) { var m = _Mark(.area, x: channel(x), y: channel(y)); m.stacking = stacking; m.series = "\(series.from)"; mark = m }
    nonisolated public init<X: Plottable, Y: Plottable>(x: PlottableValue<X>, yStart: PlottableValue<Y>, yEnd: PlottableValue<Y>) { mark = _Mark(.area, x: channel(x), y: channel(yStart, yEnd)) }
    nonisolated public init<X: Plottable, Y: Plottable, S: Plottable>(x: PlottableValue<X>, yStart: PlottableValue<Y>, yEnd: PlottableValue<Y>, series: PlottableValue<S>) { var m = _Mark(.area, x: channel(x), y: channel(yStart, yEnd)); m.series = "\(series.from)"; mark = m }
}
public struct PointMark: _PrimitiveChartContent {
    let mark: _Mark
    public func _marks() -> [_Mark] { [mark] }
    nonisolated public init<X: Plottable, Y: Plottable>(x: PlottableValue<X>, y: PlottableValue<Y>) { mark = _Mark(.point, x: channel(x), y: channel(y)) }
}
public struct BarMark: _PrimitiveChartContent {
    let mark: _Mark
    public func _marks() -> [_Mark] { [mark] }
    nonisolated private init(_ x: _Mark.Channel?, _ y: _Mark.Channel?, _ width: MarkDimension, _ height: MarkDimension, _ stacking: MarkStackingMethod) { var m = _Mark(.bar, x: x, y: y); m.width = width; m.height = height; m.stacking = stacking; mark = m }
    nonisolated public init<X: Plottable, Y: Plottable>(x: PlottableValue<X>, y: PlottableValue<Y>, width: MarkDimension = .automatic, height: MarkDimension = .automatic, stacking: MarkStackingMethod = .standard) { self.init(channel(x), channel(y), width, height, stacking) }
    nonisolated public init<X: Plottable, Y: Plottable>(x: PlottableValue<X>, yStart: PlottableValue<Y>, yEnd: PlottableValue<Y>, width: MarkDimension = .automatic) { self.init(channel(x), channel(yStart, yEnd), width, .automatic, .unstacked) }
    nonisolated public init<X: Plottable, Y: Plottable>(xStart: PlottableValue<X>, xEnd: PlottableValue<X>, y: PlottableValue<Y>, height: MarkDimension = .automatic) { self.init(channel(xStart, xEnd), channel(y), .automatic, height, .unstacked) }
    nonisolated public init<X: Plottable>(x: PlottableValue<X>, yStart: CGFloat? = nil, yEnd: CGFloat? = nil, width: MarkDimension = .automatic, stacking: MarkStackingMethod = .standard) { self.init(channel(x), nil, width, .automatic, stacking) }
    nonisolated public init<Y: Plottable>(xStart: CGFloat? = nil, xEnd: CGFloat? = nil, y: PlottableValue<Y>, height: MarkDimension = .automatic, stacking: MarkStackingMethod = .standard) { self.init(nil, channel(y), .automatic, height, stacking) }
}
public struct RuleMark: _PrimitiveChartContent {
    let mark: _Mark
    public func _marks() -> [_Mark] { [mark] }
    nonisolated public init<X: Plottable>(x: PlottableValue<X>, yStart: CGFloat? = nil, yEnd: CGFloat? = nil) { mark = _Mark(.rule, x: channel(x), y: nil) }
    nonisolated public init<Y: Plottable>(xStart: CGFloat? = nil, xEnd: CGFloat? = nil, y: PlottableValue<Y>) { mark = _Mark(.rule, x: nil, y: channel(y)) }
    nonisolated public init<X: Plottable, Y: Plottable>(x: PlottableValue<X>, yStart: PlottableValue<Y>, yEnd: PlottableValue<Y>) { mark = _Mark(.rule, x: channel(x), y: channel(yStart, yEnd)) }
    nonisolated public init<X: Plottable, Y: Plottable>(xStart: PlottableValue<X>, xEnd: PlottableValue<X>, y: PlottableValue<Y>) { mark = _Mark(.rule, x: channel(xStart, xEnd), y: channel(y)) }
}
public struct RectangleMark: _PrimitiveChartContent {
    let mark: _Mark
    public func _marks() -> [_Mark] { [mark] }
    nonisolated public init<X: Plottable, Y: Plottable>(x: PlottableValue<X>, y: PlottableValue<Y>, width: MarkDimension = .automatic, height: MarkDimension = .automatic) { var m = _Mark(.rectangle, x: channel(x), y: channel(y)); m.width = width; m.height = height; mark = m }
    nonisolated public init<X: Plottable, Y: Plottable>(x: PlottableValue<X>, yStart: PlottableValue<Y>, yEnd: PlottableValue<Y>, width: MarkDimension = .automatic) { var m = _Mark(.rectangle, x: channel(x), y: channel(yStart, yEnd)); m.width = width; mark = m }
    nonisolated public init<X: Plottable, Y: Plottable>(xStart: PlottableValue<X>, xEnd: PlottableValue<X>, y: PlottableValue<Y>, height: MarkDimension = .automatic) { var m = _Mark(.rectangle, x: channel(xStart, xEnd), y: channel(y)); m.height = height; mark = m }
    nonisolated public init<X: Plottable, Y: Plottable>(xStart: PlottableValue<X>, xEnd: PlottableValue<X>, yStart: PlottableValue<Y>, yEnd: PlottableValue<Y>) { mark = _Mark(.rectangle, x: channel(xStart, xEnd), y: channel(yStart, yEnd)) }
    nonisolated public init<X: Plottable>(xStart: PlottableValue<X>, xEnd: PlottableValue<X>, yStart: CGFloat? = nil, yEnd: CGFloat? = nil) { mark = _Mark(.rectangle, x: channel(xStart, xEnd), y: nil) }
    nonisolated public init<Y: Plottable>(xStart: CGFloat? = nil, xEnd: CGFloat? = nil, yStart: PlottableValue<Y>, yEnd: PlottableValue<Y>) { mark = _Mark(.rectangle, x: nil, y: channel(yStart, yEnd)) }
}
public struct SectorMark: _PrimitiveChartContent {
    let mark: _Mark
    public func _marks() -> [_Mark] { [mark] }
    nonisolated public init<V: Plottable>(angle: PlottableValue<V>, innerRadius: MarkDimension = .automatic, outerRadius: MarkDimension = .automatic, angularInset: CGFloat? = nil) { var m = _Mark(.sector, x: channel(angle), y: nil); m.inner = innerRadius; m.outer = outerRadius; m.angularInset = angularInset ?? 0; mark = m }
}

// MARK: - Mark modifiers

public struct _ModifiedMarks<Content: ChartContent>: _PrimitiveChartContent {
    let content: Content, change: (inout _Mark) -> Void
    public func _marks() -> [_Mark] { content._marks().map { var m = $0; change(&m); return m } }
}
extension ChartContent {
    private func with(_ change: @escaping (inout _Mark) -> Void) -> _ModifiedMarks<Self> { _ModifiedMarks(content: self, change: change) }
    // The innermost value of a style is the mark's, as in a view.
    public func foregroundStyle<S: ShapeStyle>(_ style: S) -> some ChartContent { with { if $0.style == nil, $0.by == nil { $0.style = AnyShapeStyle(style) } } }
    public func foregroundStyle<D: Plottable>(by value: PlottableValue<D>) -> some ChartContent { with { if $0.style == nil, $0.by == nil { $0.by = "\(value.value.primitivePlottable)" } } }
    public func lineStyle(_ style: StrokeStyle) -> some ChartContent { with { $0.line = $0.line ?? style } }
    public func lineStyle<D: Plottable>(by value: PlottableValue<D>) -> some ChartContent { with { $0.series = $0.series ?? "\(value.from)" } }
    public func interpolationMethod(_ method: InterpolationMethod) -> some ChartContent { with { $0.interpolation = $0.interpolation ?? method } }
    public func cornerRadius(_ radius: CGFloat, style: RoundedCornerStyle = .continuous) -> some ChartContent { with { $0.corner = $0.corner ?? radius } }
    public func opacity(_ opacity: Double) -> some ChartContent { with { $0.opacity *= opacity } }
    public func symbol<S: ChartSymbolShape>(_ symbol: S) -> some ChartContent { with { if $0.symbol == nil { $0.symbol = { symbol.path(in: $0) } } } }
    public func symbol<D: Plottable>(by value: PlottableValue<D>) -> some ChartContent { with { if $0.symbolBy == nil { $0.symbolBy = "\(value.value.primitivePlottable)" } } }
    public func symbol<V: View>(@ViewBuilder symbol: () -> V) -> some ChartContent { let view = AnyView(symbol()); return with { $0.symbolView = $0.symbolView ?? view } }
    public func symbolSize(_ area: CGFloat) -> some ChartContent { with { $0.area = $0.area ?? area } }
    public func symbolSize(_ size: CGSize) -> some ChartContent { with { $0.area = $0.area ?? size.width * size.height } }
    public func symbolSize<D: Plottable>(by value: PlottableValue<D>) -> some ChartContent { with { _ in } }
    public func position<D: Plottable>(by value: PlottableValue<D>, axis: Axis? = nil, span: MarkDimension = .automatic) -> some ChartContent { with { $0.positionBy = $0.positionBy ?? "\(value.value.primitivePlottable)" } }
    public func offset(_ offset: CGSize) -> some ChartContent { with { $0.offset.width += offset.width; $0.offset.height += offset.height } }
    public func offset(x: CGFloat = 0, y: CGFloat = 0) -> some ChartContent { offset(CGSize(width: x, height: y)) }
    public func annotation<C: View>(position: AnnotationPosition = .automatic, alignment: Alignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: @escaping () -> C) -> some ChartContent { with { $0.notes.append(.init(position: position, alignment: alignment, spacing: spacing ?? 4, content: { _ in AnyView(content()) })) } }
    public func annotation<C: View>(position: AnnotationPosition = .automatic, alignment: Alignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: @escaping (AnnotationContext) -> C) -> some ChartContent { with { $0.notes.append(.init(position: position, alignment: alignment, spacing: spacing ?? 4, content: { AnyView(content(AnnotationContext(targetSize: $0))) })) } }
    public func annotation<C: View>(position: AnnotationPosition = .automatic, alignment: Alignment = .center, spacing: CGFloat? = nil, overflowResolution: AnnotationOverflowResolution, @ViewBuilder content: @escaping () -> C) -> some ChartContent { annotation(position: position, alignment: alignment, spacing: spacing, content: content) }
    public func blur(radius: CGFloat) -> some ChartContent { with { $0.blur += radius } }
    public func shadow(color: Color = Color(white: 0, opacity: 0.33), radius: CGFloat, x: CGFloat = 0, y: CGFloat = 0) -> some ChartContent { with { _ in } }
    public func zIndex(_ value: Double) -> some ChartContent { with { _ in } }
    public func alignsMarkStylesWithPlotArea(_ aligns: Bool = true) -> some ChartContent { with { _ in } }
    public func compositingLayer() -> some ChartContent { with { _ in } }
    public func mask<C: ChartContent>(@ChartContentBuilder content: () -> C) -> some ChartContent { with { _ in } }
    public func clipShape<S: Shape>(_ shape: S, style: FillStyle = FillStyle()) -> some ChartContent { with { _ in } }
    public func accessibilityLabel(_ label: Text) -> some ChartContent { with { _ in } }
    public func accessibilityLabel(_ key: LocalizedStringKey) -> some ChartContent { with { _ in } }
    @_disfavoredOverload public func accessibilityLabel<S: StringProtocol>(_ label: S) -> some ChartContent { with { _ in } }
    public func accessibilityValue(_ value: Text) -> some ChartContent { with { _ in } }
    public func accessibilityValue(_ key: LocalizedStringKey) -> some ChartContent { with { _ in } }
    @_disfavoredOverload public func accessibilityValue<S: StringProtocol>(_ value: S) -> some ChartContent { with { _ in } }
    public func accessibilityHidden(_ hidden: Bool) -> some ChartContent { with { _ in } }
    public func accessibilityIdentifier(_ identifier: String) -> some ChartContent { with { _ in } }
}

// MARK: - Axes

public struct AxisMarkPreset: Sendable { public static var automatic: Self { Self() }; public static var extended: Self { Self() }; public static var aligned: Self { Self() }; public static var inset: Self { Self() } }
public struct AxisMarkPosition: Equatable, Sendable { let name: String; public static var automatic: Self { Self(name: "") }; public static var top: Self { Self(name: "top") }; public static var bottom: Self { Self(name: "bottom") }; public static var leading: Self { Self(name: "leading") }; public static var trailing: Self { Self(name: "trailing") } }
public struct AxisMarkValues: Sendable {
    enum Kind: Sendable { case automatic(Int?), step(Double), calendar(Calendar.Component, Int, Calendar?), values([Datum]) }
    let kind: Kind
    public static var automatic: Self { Self(kind: .automatic(nil)) }
    public static func automatic(desiredCount: Int? = nil, roundLowerBound: Bool? = nil, roundUpperBound: Bool? = nil) -> Self { Self(kind: .automatic(desiredCount)) }
    public static func automatic<P: Plottable & BinaryFloatingPoint>(minimumStride: P, desiredCount: Int? = nil, roundLowerBound: Bool? = nil, roundUpperBound: Bool? = nil) -> Self { Self(kind: .automatic(desiredCount)) }
    public static func stride<P: Plottable & BinaryFloatingPoint>(by step: P, roundLowerBound: Bool? = nil, roundUpperBound: Bool? = nil) -> Self { Self(kind: .step(Double(step))) }
    public static func stride(by component: Calendar.Component, count: Int = 1, roundLowerBound: Bool? = nil, roundUpperBound: Bool? = nil, calendar: Calendar? = nil) -> Self { Self(kind: .calendar(component, count, calendar)) }
}
public struct AxisValue: @unchecked Sendable {
    public let index: Int, count: Int
    let datum: Datum
    /// What the axis counts by: the fraction digits its numbers share, or a date's unit.
    var step: Double?, unit: Calendar.Component?
    public func `as`<P: Plottable>(_ type: P.Type) -> P? { datum.as(type) }
}

/// What an axis draws at one value.
public struct _AxisPart {
    enum Kind { case grid, /** nil, as far as the row of labels. */ tick(CGFloat?), label(AnyView, centered: Bool, vertical: AxisValueLabelOrientation) }
    var kind: Kind, style: AnyShapeStyle? = nil, stroke: StrokeStyle? = nil, font: Font? = nil, offset = CGSize.zero
}
@preconcurrency @MainActor public protocol AxisMark {
    associatedtype Body: AxisMark
    @AxisMarkBuilder var body: Body { get }
    func _parts(_ value: AxisValue) -> [_AxisPart]
}
extension AxisMark { public func _parts(_ value: AxisValue) -> [_AxisPart] { body._parts(value) } }
extension Never: AxisMark { public func _parts(_ value: AxisValue) -> [_AxisPart] { [] } }
@preconcurrency @MainActor public protocol _PrimitiveAxisMark: AxisMark where Body == Never {}
extension _PrimitiveAxisMark { public var body: Never { fatalError("an axis mark has no body") } }
public struct AxisGridLine: _PrimitiveAxisMark {
    let stroke: StrokeStyle?
    nonisolated public init(centered: Bool? = nil, stroke: StrokeStyle? = nil) { self.stroke = stroke }
    public func _parts(_ value: AxisValue) -> [_AxisPart] { [_AxisPart(kind: .grid, stroke: stroke)] }
}
public struct AxisTick: _PrimitiveAxisMark {
    public struct Length: ExpressibleByFloatLiteral, ExpressibleByIntegerLiteral, Sendable {
        let points: CGFloat
        public init(floatLiteral value: Double) { points = value }
        public init(integerLiteral value: Int) { points = CGFloat(value) }
        init(_ v: CGFloat) { points = v }
        public static var automatic: Self { Self(4) }
        public static var label: Self { Self(12) }
        public static var longestLabel: Self { Self(12) }
        public static func label(extendPastBy: CGFloat) -> Self { Self(12 + extendPastBy) }
    }
    let length: Length, stroke: StrokeStyle?
    nonisolated public init(centered: Bool? = nil, length: Length = .automatic, stroke: StrokeStyle? = nil) { self.length = length; self.stroke = stroke }
    nonisolated public init(centered: Bool? = nil, length: CGFloat, stroke: StrokeStyle? = nil) { self.length = Length(length); self.stroke = stroke }
    public func _parts(_ value: AxisValue) -> [_AxisPart] { [_AxisPart(kind: .tick(length.points), stroke: stroke)] }
}
public struct AxisValueLabelOrientation: Equatable, Sendable { let name: String; public static var automatic: Self { Self(name: "") }; public static var horizontal: Self { Self(name: "h") }; public static var vertical: Self { Self(name: "v") }; public static var verticalReversed: Self { Self(name: "r") } }
public struct AxisValueLabelCollisionResolution: Sendable { public static var automatic: Self { Self() }; public static var disabled: Self { Self() }; public static func greedy(priority: Double = 0, minimumSpacing: CGFloat? = nil) -> Self { Self() }; public static var greedy: Self { Self() } }
public struct AxisValueLabel<Content: View>: _PrimitiveAxisMark {
    let make: @MainActor (AxisValue) -> AnyView, centered: Bool, orientation: AxisValueLabelOrientation
    nonisolated public init(centered: Bool? = nil, anchor: UnitPoint? = nil, multiLabelAlignment: Alignment? = nil, collisionResolution: AxisValueLabelCollisionResolution = .automatic, offsetsMarks: Bool? = nil, orientation: AxisValueLabelOrientation = .automatic, horizontalSpacing: CGFloat? = nil, verticalSpacing: CGFloat? = nil, @ViewBuilder content: () -> Content) { let view = AnyView(content()); make = { _ in view }; self.centered = centered ?? false; self.orientation = orientation }
    public func _parts(_ value: AxisValue) -> [_AxisPart] { [_AxisPart(kind: .label(make(value), centered: centered, vertical: orientation))] }
}
extension AxisValueLabel where Content == Text {
    nonisolated public init(centered: Bool? = nil, anchor: UnitPoint? = nil, multiLabelAlignment: Alignment? = nil, collisionResolution: AxisValueLabelCollisionResolution = .automatic, offsetsMarks: Bool? = nil, orientation: AxisValueLabelOrientation = .automatic, horizontalSpacing: CGFloat? = nil, verticalSpacing: CGFloat? = nil) { make = { AnyView(Text(plain($0.datum, step: $0.step, unit: $0.unit))) }; self.centered = centered ?? false; self.orientation = orientation }
    nonisolated public init<F: FormatStyle>(format: F, centered: Bool? = nil, anchor: UnitPoint? = nil, multiLabelAlignment: Alignment? = nil, collisionResolution: AxisValueLabelCollisionResolution = .automatic, offsetsMarks: Bool? = nil, orientation: AxisValueLabelOrientation = .automatic, horizontalSpacing: CGFloat? = nil, verticalSpacing: CGFloat? = nil) where F.FormatInput: Plottable, F.FormatOutput == String { make = { v in AnyView(Text(v.as(F.FormatInput.self).map { format.format($0) } ?? plain(v.datum))) }; self.centered = centered ?? false; self.orientation = orientation }
    nonisolated public init<S: StringProtocol>(_ content: S, centered: Bool? = nil, anchor: UnitPoint? = nil, orientation: AxisValueLabelOrientation = .automatic) { let text = Text(content); make = { _ in AnyView(text) }; self.centered = centered ?? false; self.orientation = orientation }
}
/// A value written as an axis writes it by itself.
func plain(_ d: Datum, step: Double? = nil, unit: Calendar.Component? = nil) -> String {
    switch d {
    case .category(let s): return s
    case .number(let v):
        guard let step, v != 0, let digits = (0...6).first(where: { let s = step * pow(10, Double($0)); return abs(s - s.rounded()) < 1e-6 * s }) else { return v.formatted(.number.precision(.fractionLength(0...6))) }
        return v.formatted(.number.precision(.fractionLength(digits)))
    case .date(let t):
        let date = Date(timeIntervalSinceReferenceDate: t)
        switch unit {
        case .year: return date.formatted(.dateTime.year())
        case .month: return date.formatted(.dateTime.month(.abbreviated))
        case .hour: return date.formatted(.dateTime.hour())
        case .minute: return date.formatted(.dateTime.hour().minute())
        case .second: return date.formatted(.dateTime.hour().minute().second())
        default: return date.formatted(.dateTime.month(.abbreviated).day())
        }
    }
}

public struct _ModifiedAxisMark<Content: AxisMark>: _PrimitiveAxisMark { let content: Content, change: (inout _AxisPart) -> Void; public func _parts(_ value: AxisValue) -> [_AxisPart] { content._parts(value).map { var p = $0; change(&p); return p } } }
extension AxisMark {
    public func foregroundStyle<S: ShapeStyle>(_ style: S) -> some AxisMark { _ModifiedAxisMark(content: self) { $0.style = $0.style ?? AnyShapeStyle(style) } }
    public func font(_ font: Font?) -> some AxisMark { _ModifiedAxisMark(content: self) { $0.font = $0.font ?? font } }
    public func offset(_ offset: CGSize) -> some AxisMark { _ModifiedAxisMark(content: self) { $0.offset.width += offset.width; $0.offset.height += offset.height } }
    public func offset(x: CGFloat = 0, y: CGFloat = 0) -> some AxisMark { offset(CGSize(width: x, height: y)) }
}
extension Optional: AxisMark where Wrapped: AxisMark { public var body: Never { fatalError("an optional has no body") }; public func _parts(_ value: AxisValue) -> [_AxisPart] { self?._parts(value) ?? [] } }
extension BuilderConditional: AxisMark where TrueContent: AxisMark, FalseContent: AxisMark { public var body: Never { fatalError("a condition has no body") }; public func _parts(_ value: AxisValue) -> [_AxisPart] { switch side { case .yes(let c): c._parts(value); case .no(let c): c._parts(value) } } }
public struct AnyAxisMark: _PrimitiveAxisMark { let mark: any AxisMark; public init(_ mark: any AxisMark) { self.mark = mark }; public init<M: AxisMark>(erasing mark: M) { self.mark = mark }; public func _parts(_ value: AxisValue) -> [_AxisPart] { mark._parts(value) } }
public struct _EmptyAxisMark: _PrimitiveAxisMark { public func _parts(_ value: AxisValue) -> [_AxisPart] { [] } }
public struct _AxisMarkPair<A: AxisMark, B: AxisMark>: _PrimitiveAxisMark { let a: A, b: B; public func _parts(_ value: AxisValue) -> [_AxisPart] { a._parts(value) + b._parts(value) } }
@resultBuilder public struct AxisMarkBuilder {
    public static func buildExpression<C: AxisMark>(_ content: C) -> C { content }
    public static func buildBlock() -> _EmptyAxisMark { _EmptyAxisMark() }
    public static func buildPartialBlock<C: AxisMark>(first: C) -> C { first }
    public static func buildPartialBlock<A: AxisMark, B: AxisMark>(accumulated: A, next: B) -> _AxisMarkPair<A, B> { _AxisMarkPair(a: accumulated, b: next) }
    public static func buildIf<C: AxisMark>(_ content: C?) -> C? { content }
    public static func buildEither<T: AxisMark, F: AxisMark>(first: T) -> BuilderConditional<T, F> { BuilderConditional(side: .yes(first)) }
    public static func buildEither<T: AxisMark, F: AxisMark>(second: F) -> BuilderConditional<T, F> { BuilderConditional(side: .no(second)) }
    public static func buildLimitedAvailability(_ content: any AxisMark) -> AnyAxisMark { AnyAxisMark(content) }
}

/// One set of an axis's marks.
public struct _AxisSet { let position: AxisMarkPosition, values: AxisMarkValues, parts: @MainActor (AxisValue) -> [_AxisPart] }
@preconcurrency @MainActor public protocol AxisContent {
    associatedtype Body: AxisContent
    @AxisContentBuilder var body: Body { get }
    func _sets() -> [_AxisSet]
}
extension AxisContent { public func _sets() -> [_AxisSet] { body._sets() }; public func compositingLayer() -> some AxisContent { self } }
extension Never: AxisContent { public func _sets() -> [_AxisSet] { [] } }
public struct AxisMarks<Content: AxisMark>: AxisContent {
    let set: _AxisSet
    public var body: Never { fatalError("AxisMarks has no body") }
    public func _sets() -> [_AxisSet] { [set] }
    nonisolated public init(preset: AxisMarkPreset = .automatic, position: AxisMarkPosition = .automatic, values: AxisMarkValues = .automatic, @AxisMarkBuilder content: @escaping (AxisValue) -> Content) { set = _AxisSet(position: position, values: values) { content($0)._parts($0) } }
    nonisolated public init(preset: AxisMarkPreset = .automatic, position: AxisMarkPosition = .automatic, values: AxisMarkValues = .automatic, @AxisMarkBuilder content: @escaping () -> Content) { set = _AxisSet(position: position, values: values) { content()._parts($0) } }
    nonisolated public init<V: Plottable>(preset: AxisMarkPreset = .automatic, position: AxisMarkPosition = .automatic, values: [V], @AxisMarkBuilder content: @escaping (AxisValue) -> Content) { set = _AxisSet(position: position, values: AxisMarkValues(kind: .values(values.map { Datum($0) }))) { content($0)._parts($0) } }
    nonisolated public init<V: Plottable>(preset: AxisMarkPreset = .automatic, position: AxisMarkPosition = .automatic, values: [V], @AxisMarkBuilder content: @escaping () -> Content) { set = _AxisSet(position: position, values: AxisMarkValues(kind: .values(values.map { Datum($0) }))) { content()._parts($0) } }
}
public typealias _DefaultAxisMark = _AxisMarkPair<AxisGridLine, AxisValueLabel<Text>>
extension AxisMarks where Content == _DefaultAxisMark {
    nonisolated private init(_ position: AxisMarkPosition, _ values: AxisMarkValues, _ stroke: StrokeStyle?, _ label: AxisValueLabel<Text>) { set = _AxisSet(position: position, values: values) { AxisGridLine(stroke: stroke)._parts($0) + [_AxisPart(kind: .tick(nil), stroke: stroke)] + label._parts($0) } }
    nonisolated public init(preset: AxisMarkPreset = .automatic, position: AxisMarkPosition = .automatic, values: AxisMarkValues = .automatic, stroke: StrokeStyle? = nil) { self.init(position, values, stroke, AxisValueLabel()) }
    nonisolated public init<V: Plottable>(preset: AxisMarkPreset = .automatic, position: AxisMarkPosition = .automatic, values: [V], stroke: StrokeStyle? = nil) { self.init(position, AxisMarkValues(kind: .values(values.map { Datum($0) })), stroke, AxisValueLabel()) }
    nonisolated public init<F: FormatStyle>(format: F, preset: AxisMarkPreset = .automatic, position: AxisMarkPosition = .automatic, values: AxisMarkValues = .automatic, stroke: StrokeStyle? = nil) where F.FormatInput: Plottable, F.FormatOutput == String { self.init(position, values, stroke, AxisValueLabel(format: format)) }
    nonisolated public init<F: FormatStyle>(format: F, preset: AxisMarkPreset = .automatic, position: AxisMarkPosition = .automatic, values: [F.FormatInput], stroke: StrokeStyle? = nil) where F.FormatInput: Plottable, F.FormatOutput == String { self.init(position, AxisMarkValues(kind: .values(values.map { Datum($0) })), stroke, AxisValueLabel(format: format)) }
}
extension Optional: AxisContent where Wrapped: AxisContent { public var body: Never { fatalError("an optional has no body") }; public func _sets() -> [_AxisSet] { self?._sets() ?? [] } }
extension BuilderConditional: AxisContent where TrueContent: AxisContent, FalseContent: AxisContent { public var body: Never { fatalError("a condition has no body") }; public func _sets() -> [_AxisSet] { switch side { case .yes(let c): c._sets(); case .no(let c): c._sets() } } }
public struct AnyAxisContent: AxisContent { let content: any AxisContent; public init(_ content: any AxisContent) { self.content = content }; public init<C: AxisContent>(erasing content: C) { self.content = content }; public var body: Never { fatalError("erased") }; public func _sets() -> [_AxisSet] { content._sets() } }
public struct _EmptyAxisContent: AxisContent { public var body: Never { fatalError("empty") }; public func _sets() -> [_AxisSet] { [] } }
public struct _AxisContentPair<A: AxisContent, B: AxisContent>: AxisContent { let a: A, b: B; public var body: Never { fatalError("a pair has no body") }; public func _sets() -> [_AxisSet] { a._sets() + b._sets() } }
@resultBuilder public struct AxisContentBuilder {
    public static func buildExpression<C: AxisContent>(_ content: C) -> C { content }
    public static func buildBlock() -> _EmptyAxisContent { _EmptyAxisContent() }
    public static func buildPartialBlock<C: AxisContent>(first: C) -> C { first }
    public static func buildPartialBlock<A: AxisContent, B: AxisContent>(accumulated: A, next: B) -> _AxisContentPair<A, B> { _AxisContentPair(a: accumulated, b: next) }
    public static func buildIf<C: AxisContent>(_ content: C?) -> C? { content }
    public static func buildEither<T: AxisContent, F: AxisContent>(first: T) -> BuilderConditional<T, F> { BuilderConditional(side: .yes(first)) }
    public static func buildEither<T: AxisContent, F: AxisContent>(second: F) -> BuilderConditional<T, F> { BuilderConditional(side: .no(second)) }
    public static func buildLimitedAvailability(_ content: any AxisContent) -> AnyAxisContent { AnyAxisContent(content) }
}

// MARK: - What a chart is told by the views around it

public struct ScaleType: Equatable, Sendable { let name: String; public static var linear: Self { Self(name: "linear") }; public static var log: Self { Self(name: "log") }; public static var date: Self { Self(name: "date") }; public static var category: Self { Self(name: "category") }; public static var squareRoot: Self { Self(name: "sqrt") }; public static var symmetricLog: Self { Self(name: "symlog") } }
public protocol ScaleDomain { func _domain() -> _Domain }
public struct _Domain { enum Kind { case automatic(includesZero: Bool?, reversed: Bool), range(Datum, Datum), values([Datum]) }; let kind: Kind }
extension ClosedRange: ScaleDomain where Bound: Plottable { public func _domain() -> _Domain { _Domain(kind: .range(Datum(lowerBound), Datum(upperBound))) } }
extension Array: ScaleDomain where Element: Plottable { public func _domain() -> _Domain { let d = map { Datum($0) }; return _Domain(kind: d.count > 1 && d.allSatisfy { $0.amount != nil } ? .range(d.first!, d.last!) : .values(d)) } }
public struct AutomaticScaleDomain: ScaleDomain { let includesZero: Bool?, reversed: Bool; public func _domain() -> _Domain { _Domain(kind: .automatic(includesZero: includesZero, reversed: reversed)) } }
extension ScaleDomain where Self == AutomaticScaleDomain {
    public static var automatic: Self { Self(includesZero: nil, reversed: false) }
    public static func automatic(includesZero: Bool? = nil, reversed: Bool? = nil) -> Self { Self(includesZero: includesZero, reversed: reversed ?? false) }
}
public protocol ScaleRange {}
extension Array: ScaleRange {}
public protocol PositionScaleRange { func _padding() -> (CGFloat, CGFloat) }
public struct PlotDimensionScaleRange: PositionScaleRange { let start: CGFloat, end: CGFloat; public func _padding() -> (CGFloat, CGFloat) { (start, end) } }
extension PositionScaleRange where Self == PlotDimensionScaleRange {
    public static var plotDimension: Self { Self(start: 0, end: 0) }
    public static func plotDimension(padding: CGFloat) -> Self { Self(start: padding, end: padding) }
    public static func plotDimension(startPadding: CGFloat = 0, endPadding: CGFloat = 0) -> Self { Self(start: startPadding, end: endPadding) }
}

struct ChartSettings {
    struct Scale { var domain: _Domain?, type: ScaleType?, padding: (CGFloat, CGFloat) = (0, 0) }
    enum AxisChoice { case automatic, hidden, content(@MainActor () -> [_AxisSet]) }
    var x = Scale(), y = Scale(), xAxis = AxisChoice.automatic, yAxis = AxisChoice.automatic
    var legend = Visibility.automatic, legendView: AnyView?, legendTop = false
    var styles: [(String, AnyShapeStyle)] = [], styleList: [AnyShapeStyle] = [], gradient: Gradient?, styleFor: ((String) -> AnyShapeStyle?)?
    var plot: ((AnyView) -> AnyView)?, overlays: [(ChartProxy) -> AnyView] = [], backgrounds: [(ChartProxy) -> AnyView] = []
    var xLabel: AnyView?, yLabel: AnyView?
    var select: ((ChartProxy, CGPoint?) -> Void)?
}
private struct ChartSettingsKey: EnvironmentKey { nonisolated(unsafe) static let defaultValue = ChartSettings() }
extension EnvironmentValues { var chart: ChartSettings { get { self[ChartSettingsKey.self] } set { self[ChartSettingsKey.self] = newValue } } }
public enum ChartScrollTargetPlaceholder {}

extension View {
    func chart(_ change: @escaping (inout ChartSettings) -> Void) -> some View { transformEnvironment(\.chart, transform: change) }
    public func chartXScale<D: ScaleDomain>(domain: D, type: ScaleType? = nil) -> some View { chart { $0.x.domain = domain._domain(); $0.x.type = type } }
    public func chartYScale<D: ScaleDomain>(domain: D, type: ScaleType? = nil) -> some View { chart { $0.y.domain = domain._domain(); $0.y.type = type } }
    public func chartXScale<D: ScaleDomain, R: PositionScaleRange>(domain: D, range: R, type: ScaleType? = nil) -> some View { chart { $0.x = .init(domain: domain._domain(), type: type, padding: range._padding()) } }
    public func chartYScale<D: ScaleDomain, R: PositionScaleRange>(domain: D, range: R, type: ScaleType? = nil) -> some View { chart { $0.y = .init(domain: domain._domain(), type: type, padding: range._padding()) } }
    public func chartXScale<R: PositionScaleRange>(range: R, type: ScaleType? = nil) -> some View { chart { $0.x.padding = range._padding(); $0.x.type = type } }
    public func chartYScale<R: PositionScaleRange>(range: R, type: ScaleType? = nil) -> some View { chart { $0.y.padding = range._padding(); $0.y.type = type } }
    public func chartXScale(type: ScaleType? = nil) -> some View { chart { $0.x.type = type } }
    public func chartYScale(type: ScaleType? = nil) -> some View { chart { $0.y.type = type } }
    public func chartXAxis(_ visibility: Visibility) -> some View { chart { $0.xAxis = visibility == .hidden ? .hidden : .automatic } }
    public func chartYAxis(_ visibility: Visibility) -> some View { chart { $0.yAxis = visibility == .hidden ? .hidden : .automatic } }
    public func chartXAxis<C: AxisContent>(@AxisContentBuilder content: () -> C) -> some View { let c = content(); return chart { $0.xAxis = .content { c._sets() } } }
    public func chartYAxis<C: AxisContent>(@AxisContentBuilder content: () -> C) -> some View { let c = content(); return chart { $0.yAxis = .content { c._sets() } } }
    public func chartLegend(_ visibility: Visibility) -> some View { chart { $0.legend = visibility } }
    public func chartLegend(position: AnnotationPosition = .automatic, alignment: Alignment? = nil, spacing: CGFloat? = nil) -> some View { chart { $0.legendTop = position == .top; $0.legend = .visible } }
    public func chartLegend<C: View>(position: AnnotationPosition = .automatic, alignment: Alignment? = nil, spacing: CGFloat? = nil, @ViewBuilder content: () -> C) -> some View { let v = AnyView(content()); return chart { $0.legendTop = position == .top; $0.legendView = v } }
    public func chartForegroundStyleScale<D: Plottable, S: ShapeStyle>(_ mapping: KeyValuePairs<D, S>) -> some View { chart { $0.styles = mapping.map { ("\($0.key.primitivePlottable)", AnyShapeStyle($0.value)) } } }
    public func chartForegroundStyleScale<D: Plottable, S: ShapeStyle>(domain: [D], range: [S]) -> some View { chart { $0.styles = zip(domain, range).map { ("\($0.primitivePlottable)", AnyShapeStyle($1)) } } }
    public func chartForegroundStyleScale<S: ShapeStyle>(range: [S]) -> some View { chart { $0.styleList = range.map { AnyShapeStyle($0) } } }
    /// Numbers along the gradient, from nothing (or the least, below it) to the most.
    public func chartForegroundStyleScale(range: Gradient) -> some View { chart { $0.gradient = range } }
    public func chartForegroundStyleScale<D: Plottable, S: ShapeStyle>(domain: [D], mapping: @escaping (D) -> S) -> some View { chart { $0.styles = domain.map { ("\($0.primitivePlottable)", AnyShapeStyle(mapping($0))) } } }
    public func chartForegroundStyleScale<D: Plottable, S: ShapeStyle>(mapping: @escaping (D) -> S) -> some View { chart { $0.styleFor = { Datum.category($0).as(D.self).map { AnyShapeStyle(mapping($0)) } } } }
    public func chartPlotStyle<C: View>(@ViewBuilder content: @escaping (ChartPlotContent) -> C) -> some View { chart { $0.plot = { AnyView(content(ChartPlotContent(view: $0))) } } }
    public func chartOverlay<V: View>(alignment: Alignment = .center, @ViewBuilder content: @escaping (ChartProxy) -> V) -> some View { chart { $0.overlays.append { AnyView(content($0)) } } }
    public func chartBackground<V: View>(alignment: Alignment = .center, @ViewBuilder content: @escaping (ChartProxy) -> V) -> some View { chart { $0.backgrounds.append { AnyView(content($0)) } } }
    public func chartXAxisLabel<S: StringProtocol>(_ label: S, position: AnnotationPosition = .automatic, alignment: Alignment? = nil, spacing: CGFloat? = nil) -> some View { chart { $0.xLabel = AnyView(Text(label)) } }
    public func chartYAxisLabel<S: StringProtocol>(_ label: S, position: AnnotationPosition = .automatic, alignment: Alignment? = nil, spacing: CGFloat? = nil) -> some View { chart { $0.yLabel = AnyView(Text(label)) } }
    @_disfavoredOverload public func chartXAxisLabel(_ labelKey: LocalizedStringKey, position: AnnotationPosition = .automatic, alignment: Alignment? = nil, spacing: CGFloat? = nil) -> some View { chart { $0.xLabel = AnyView(Text(labelKey)) } }
    @_disfavoredOverload public func chartYAxisLabel(_ labelKey: LocalizedStringKey, position: AnnotationPosition = .automatic, alignment: Alignment? = nil, spacing: CGFloat? = nil) -> some View { chart { $0.yLabel = AnyView(Text(labelKey)) } }
    public func chartXAxisLabel<C: View>(position: AnnotationPosition = .automatic, alignment: Alignment? = nil, spacing: CGFloat? = nil, @ViewBuilder content: () -> C) -> some View { let v = AnyView(content()); return chart { $0.xLabel = v } }
    public func chartYAxisLabel<C: View>(position: AnnotationPosition = .automatic, alignment: Alignment? = nil, spacing: CGFloat? = nil, @ViewBuilder content: () -> C) -> some View { let v = AnyView(content()); return chart { $0.yLabel = v } }
    public func chartXSelection<P: Plottable>(value: Binding<P?>) -> some View { chart { $0.select = { proxy, at in value.wrappedValue = at.flatMap { proxy.value(atX: $0.x) } } } }
    public func chartYSelection<P: Plottable>(value: Binding<P?>) -> some View { chart { $0.select = { proxy, at in value.wrappedValue = at.flatMap { proxy.value(atY: $0.y) } } } }
    // Kept as they are: the whole domain is shown, unscrolled.
    public func chartScrollableAxes(_ axes: Axis.Set) -> some View { self }
    public func chartXVisibleDomain<P: Plottable & Numeric>(length: P) -> some View { self }
    public func chartYVisibleDomain<P: Plottable & Numeric>(length: P) -> some View { self }
    public func chartScrollPosition<P: Plottable>(x: Binding<P>) -> some View { self }
    public func chartScrollPosition<P: Plottable>(initialX: P) -> some View { self }
    public func chartAngleSelection<P: Plottable>(value: Binding<P?>) -> some View { self }
    public func chartGesture<G: Gesture>(_ gesture: @escaping (ChartProxy) -> G) -> some View { self }
}
public struct ChartPlotContent: View { let view: AnyView; public var body: some View { view } }

// MARK: - Scales

struct PlotScale {
    /// How many intervals an axis has by itself, or the nearest to it.
    static let intervals = 3
    enum Kind { case linear(Double, Double), category([String]) }
    var kind: Kind, isDate = false, length: CGFloat, flipped: Bool, pad: (CGFloat, CGFloat) = (0, 0), log = false
    /// What its ends were rounded by, which its marks then go by.
    var step: Double?
    private func place(_ share: CGFloat) -> CGFloat { let s = flipped ? 1 - share : share; return pad.0 + s * max(0, length - pad.0 - pad.1) }
    private func t(_ v: Double) -> Double { log ? Foundation.log(max(v, .leastNormalMagnitude)) : v }
    /// The width of one category.
    var band: CGFloat { if case .category(let c) = kind { return max(0, length - pad.0 - pad.1) / CGFloat(max(1, c.count)) }; return 0 }
    func position(_ d: Datum) -> CGFloat? {
        switch (kind, d) {
        case (.linear(let a, let b), .number(let v)), (.linear(let a, let b), .date(let v)): return place(t(b) == t(a) ? 0.5 : CGFloat((t(v) - t(a)) / (t(b) - t(a))))
        case (.category(let c), .category(let s)): return c.firstIndex(of: s).map { place((CGFloat($0) + 0.5) / CGFloat(c.count)) }
        default: return nil
        }
    }
    func datum(at p: CGFloat) -> Datum? {
        var share = Double((p - pad.0) / max(1, length - pad.0 - pad.1)); if flipped { share = 1 - share }
        switch kind {
        case .linear(let a, let b): let v = log ? exp(t(a) + share * (t(b) - t(a))) : a + share * (b - a); return isDate ? .date(v) : .number(v)
        case .category(let c): return c.isEmpty ? nil : .category(c[min(c.count - 1, max(0, Int(share * Double(c.count))))])
        }
    }
    /// The step whose intervals over the values are nearest `count`, and then reach least past them: of 1, 2 and 5, and 25
    /// among whole numbers (every axis of motu's Twenty and of Data-Visualization's gallery, ios-apps run 52254263390).
    /// Where the ends are `isFixed`, of the intervals between them.
    static func niceStep(_ low: Double, _ high: Double, _ count: Int, isFixed: Bool = false) -> Double {
        let span = high - low
        guard span > 0, span.isFinite else { return 1 }
        let top = Int(log10(span).rounded(.up))
        var best = (step: 1.0, off: Double.infinity, reach: Double.infinity)
        for power in (top - 3)...top { for digit in [1, 2, 2.5, 5] where digit != 2.5 || power >= 1 {
            let step = digit * pow(10, Double(power)), intervals = isFixed ? (high / step + 1e-9).rounded(.down) - (low / step - 1e-9).rounded(.up) : (high / step - 1e-9).rounded(.up) - (low / step + 1e-9).rounded(.down)
            let off = abs(intervals - Double(count)), reach = intervals * step
            guard reach <= 2 * span + 1e-9 * step else { continue }
            if off < best.off || (off == best.off && reach < best.reach * (1 - 1e-9)) { best = (step, off, reach) }
        } }
        return best.step
    }
    static let dateSteps: [(Calendar.Component, Int, Double)] = [(.second, 1, 1), (.second, 5, 5), (.second, 15, 15), (.second, 30, 30), (.minute, 1, 60), (.minute, 5, 300), (.minute, 15, 900), (.minute, 30, 1800), (.hour, 1, 3600), (.hour, 3, 10800), (.hour, 6, 21600), (.hour, 12, 43200), (.day, 1, 86400), (.day, 2, 172_800), (.day, 7, 604_800), (.day, 14, 1_209_600), (.month, 1, 2_629_800), (.month, 2, 5_259_600), (.month, 3, 7_889_400), (.month, 6, 15_778_800), (.year, 1, 31_557_600), (.year, 2, 63_115_200), (.year, 5, 157_788_000), (.year, 10, 315_576_000)]
    /// Dates by a step of `dateSteps`, counted from the start of what holds them: every other day from the first shown, weeks
    /// from the year's first, months from January.
    private static func dates(_ low: Double, _ high: Double, _ step: (Calendar.Component, Int, Double)) -> [Datum] {
        let calendar = Calendar.current, start = Date(timeIntervalSinceReferenceDate: low)
        let isWeeks = step.0 == .day && step.1 >= 7
        func origin(_ date: Date) -> Date {
            let year = calendar.dateInterval(of: .year, for: date)?.start ?? date
            if isWeeks { return calendar.dateInterval(of: .weekOfYear, for: year)?.start ?? year }
            switch step.0 {
            case .year: return calendar.date(from: DateComponents(year: calendar.component(.year, from: date) / step.1 * step.1)) ?? year
            case .month: return year
            case .day: return calendar.startOfDay(for: date)
            case .hour: return calendar.startOfDay(for: date)
            case .minute: return calendar.dateInterval(of: .hour, for: date)?.start ?? date
            default: return calendar.dateInterval(of: .minute, for: date)?.start ?? date
            }
        }
        let from = origin(start)
        var out: [Datum] = [], index = 0
        while out.count < 100, index < 1000 {
            guard let next = calendar.date(byAdding: step.0, value: index * step.1, to: from) else { break }
            let t = next.timeIntervalSinceReferenceDate
            if t > high { break }
            if t >= low { out.append(.date(t)) }
            index += 1
        }
        return out
    }
    func ticks(_ values: AxisMarkValues) -> (at: [Datum], step: Double?, unit: Calendar.Component?) {
        if case .values(let v) = values.kind { return (v.filter { position($0) != nil }, nil, nil) }
        switch kind {
        case .category(let c): return (c.map { .category($0) }, nil, nil)
        case .linear(let a, let b):
            let low = min(a, b), high = max(a, b)
            func dates(_ unit: Calendar.Component, _ n: Int, _ calendar: Calendar) -> [Datum] {
                var out: [Datum] = []; var d = calendar.dateInterval(of: unit, for: Date(timeIntervalSinceReferenceDate: low))?.start ?? Date(timeIntervalSinceReferenceDate: low)
                while d.timeIntervalSinceReferenceDate <= high, out.count < 400 { if d.timeIntervalSinceReferenceDate >= low { out.append(.date(d.timeIntervalSinceReferenceDate)) }; guard let next = calendar.date(byAdding: unit, value: max(1, n), to: d), next > d else { break }; d = next }
                return out
            }
            if case .calendar(let unit, let n, let calendar) = values.kind { return (isDate ? dates(unit, n, calendar ?? .current) : [], nil, unit) }
            var count = Self.intervals; if case .automatic(let n?) = values.kind { count = n }
            if isDate, high > low {
                let raw = (high - low) / Double(max(1, count)); let s = Self.dateSteps.min { abs(Foundation.log($0.2 / raw)) < abs(Foundation.log($1.2 / raw)) }!
                return (Self.dates(low, high, s), nil, s.0)
            }
            var step = count == Self.intervals ? self.step ?? Self.niceStep(low, high, count, isFixed: true) : Self.niceStep(low, high, count, isFixed: true); if case .step(let s) = values.kind, s > 0 { step = s }
            let first = (low / step - 1e-9).rounded(.up), last = (high / step + 1e-9).rounded(.down)
            guard first <= last, last - first < 400 else { return ([], nil, nil) }
            return (Swift.stride(from: first, through: last, by: 1).map { isDate ? .date($0 * step) : .number($0 * step + 0) }, step, nil)
        }
    }
}

public struct ChartProxy: @unchecked Sendable {
    let x: PlotScale?, y: PlotScale?, anchor: Anchor<CGRect>?
    public let plotSize: CGSize
    public var plotAreaSize: CGSize { plotSize }
    public var plotAreaFrame: Anchor<CGRect> { anchor! }
    public var plotFrame: Anchor<CGRect>? { anchor }
    public func position<P: Plottable>(forX value: P) -> CGFloat? { x?.position(Datum(value)) }
    public func position<P: Plottable>(forY value: P) -> CGFloat? { y?.position(Datum(value)) }
    public func position<X: Plottable, Y: Plottable>(for value: (x: X, y: Y)) -> CGPoint? { position(forX: value.x).flatMap { px in position(forY: value.y).map { CGPoint(x: px, y: $0) } } }
    public func value<P: Plottable>(atX position: CGFloat, as type: P.Type = P.self) -> P? { x?.datum(at: position)?.as(type) }
    public func value<P: Plottable>(atY position: CGFloat, as type: P.Type = P.self) -> P? { y?.datum(at: position)?.as(type) }
    public func value<X: Plottable, Y: Plottable>(at position: CGPoint, as type: (X, Y).Type = (X, Y).self) -> (X, Y)? { value(atX: position.x, as: X.self).flatMap { a in value(atY: position.y, as: Y.self).map { (a, $0) } } }
    public func positionRange<P: Plottable>(forX value: P) -> ClosedRange<CGFloat>? { guard let x, let p = x.position(Datum(value)) else { return nil }; return p - x.band / 2 ... p + x.band / 2 }
    public func positionRange<P: Plottable>(forY value: P) -> ClosedRange<CGFloat>? { guard let y, let p = y.position(Datum(value)) else { return nil }; return p - y.band / 2 ... p + y.band / 2 }
    public func selectXValue(at position: CGFloat) {}
    public func selectYValue(at position: CGFloat) {}
}
private struct PlotAnchorKey: PreferenceKey { static var defaultValue: Anchor<CGRect>? { nil }; static func reduce(value: inout Anchor<CGRect>?, nextValue: () -> Anchor<CGRect>?) { value = value ?? nextValue() } }

// MARK: - The chart

public struct Chart<Content: ChartContent>: View {
    let content: Content
    @Environment(\.chart) private var settings
    public init(@ChartContentBuilder content: () -> Content) { self.content = content() }
    public init<Data: RandomAccessCollection, C: ChartContent>(_ data: Data, @ChartContentBuilder content: @escaping (Data.Element) -> C) where Content == ForEach<Data, Data.Element.ID, C>, Data.Element: Identifiable { self.content = ForEach(data, content: content) }
    public init<Data: RandomAccessCollection, ID: Hashable, C: ChartContent>(_ data: Data, id: KeyPath<Data.Element, ID>, @ChartContentBuilder content: @escaping (Data.Element) -> C) where Content == ForEach<Data, ID, C> { self.content = ForEach(data, id: id, content: content) }
    public var body: some View { ChartBody(plan: ChartPlan(content._marks(), settings), settings: settings) }
}
public struct Plot<Content: ChartContent>: _PrimitiveChartContent { let content: Content; public init(@ChartContentBuilder content: () -> Content) { self.content = content() }; public func _marks() -> [_Mark] { content._marks() } }

/// The marks with their styles, stacked, and the domains they span.
@MainActor struct ChartPlan {
    var marks: [_Mark] = [], names: [String] = [], legend: [(String, AnyShapeStyle)] = [], pie = false
    var x: PlotScale?, y: PlotScale?
    /// Bars stand on x (or lie along it).
    var upright = true
    private(set) var positions: [String] = []

    init(_ all: [_Mark], _ s: ChartSettings) {
        marks = all; pie = !all.isEmpty && all.allSatisfy { $0.kind == .sector }
        for m in marks { if let n = m.by ?? m.symbolBy, !names.contains(n) { names.append(n) }; if let p = m.positionBy, !positions.contains(p) { positions.append(p) } }
        for i in marks.indices {
            if let by = marks[i].by { marks[i].style = marks[i].style ?? style(by, s) }
            if let by = marks[i].symbolBy, marks[i].symbol == nil { let shape = BasicChartSymbolShape(kind: symbols[(names.firstIndex(of: by) ?? 0) % symbols.count]); marks[i].symbol = { shape.path(in: $0) } }
        }
        legend = names.map { ($0, style($0, s)) }
        upright = !marks.contains { $0.kind == .bar && $0.y.map { if case .category = $0.from { true } else { false } } == true && $0.x?.from.amount != nil }
        stack()
        x = scale(\.x, s.x, flipped: false, zero: marks.contains { $0.kind == .bar } && !upright)
        y = scale(\.y, s.y, flipped: true, zero: marks.contains { ($0.kind == .bar && upright) || $0.kind == .area })
    }

    func style(_ name: String, _ s: ChartSettings) -> AnyShapeStyle {
        if let v = s.styles.first(where: { $0.0 == name })?.1 ?? s.styleFor?(name) { return v }
        if let gradient = s.gradient, let value = Double(name) {
            let all = names.compactMap(Double.init), low = min(0, all.min() ?? 0), high = max(all.max() ?? 0, low)
            return AnyShapeStyle(ChartLook.color(at: high > low ? (value - low) / (high - low) : 0, of: gradient))
        }
        let i = names.firstIndex(of: name) ?? 0
        return s.styleList.isEmpty ? AnyShapeStyle(ChartLook.palette[i % ChartLook.palette.count]) : s.styleList[i % s.styleList.count]
    }

    /// Bars and areas at one place stand on each other.
    private mutating func stack() {
        let along: WritableKeyPath<_Mark, _Mark.Channel?> = upright ? \.y : \.x, across: KeyPath<_Mark, _Mark.Channel?> = upright ? \.x : \.y
        var alone: [String: [Int]] = [:], up: [String: Double] = [:], down: [String: Double] = [:], places: [String: [Int]] = [:]
        for i in marks.indices where (marks[i].kind == .bar || marks[i].kind == .area) && marks[i][keyPath: along]?.to == nil && !(marks[i][keyPath: across].map { $0.to != nil && !$0.bin } ?? false) {
            let key = "\(marks[i].kind)|\(marks[i][keyPath: across].map { "\($0.from)" } ?? "")|\(marks[i].positionBy ?? "")"
            guard let c = marks[i][keyPath: along], let v = c.from.amount else { continue }
            let base = marks[i].stacking.kind == .unstacked ? 0 : (v >= 0 ? up[key] ?? 0 : down[key] ?? 0)
            alone[key, default: []].append(i)
            if marks[i].stacking.kind != .unstacked { if v >= 0 { up[key] = base + v } else { down[key] = base + v } }
            marks[i].isStacked = true; marks[i][keyPath: along]!.from = .number(base); marks[i][keyPath: along]!.to = .number(base + v)
            if [.normalized, .center].contains(marks[i].stacking.kind) { places[key, default: []].append(i) }
        }
        // A bar's far end is round.
        for list in alone.values where list.count == 1 && marks[list[0]].kind == .bar { marks[list[0]].isRoundEnded = true }
        for (key, list) in places { let total = up[key] ?? 0; guard total > 0 else { continue }
            for i in list { guard let c = marks[i][keyPath: along], let a = c.from.amount, let b = c.to?.amount else { continue }
                let f: (Double) -> Double = marks[i].stacking.kind == .center ? { $0 - total / 2 } : { $0 / total }
                marks[i][keyPath: along]!.from = .number(f(a)); marks[i][keyPath: along]!.to = .number(f(b)) } }
    }

    private func scale(_ side: KeyPath<_Mark, _Mark.Channel?>, _ s: ChartSettings.Scale, flipped: Bool, zero: Bool) -> PlotScale? {
        if pie { return nil }
        let data = marks.compactMap { $0[keyPath: side] }.flatMap { [$0.from] + ($0.to.map { [$0] } ?? []) }
        var isDate = data.contains { if case .date = $0 { true } else { false } }
        func linear(_ a: Double, _ b: Double) -> PlotScale { PlotScale(kind: .linear(a, b), isDate: isDate, length: 0, flipped: flipped, pad: s.padding, log: s.type == .log) }
        func categories(_ d: [Datum]) -> PlotScale { var c: [String] = []; for case .category(let v) in d where !c.contains(v) { c.append(v) }; return PlotScale(kind: .category(c), length: 0, flipped: false, pad: s.padding) }
        switch s.domain?.kind {
        case .range(let a, let b): if case .date = a { isDate = true }; if let a = a.amount, let b = b.amount { return linear(a, b) }; return categories([a, b])
        case .values(let v): return categories(v)
        case .automatic, nil:
            if data.contains(where: { if case .category = $0 { true } else { false } }) { return categories(data) }
            let v = data.compactMap(\.amount).filter(\.isFinite); guard var a = v.min(), var b = v.max() else { return nil }
            var rounded: Double?, includes: Bool?, reversed = false; if case .automatic(let z, let r)? = s.domain?.kind { includes = z; reversed = r }
            if !isDate {
                if includes ?? (zero || (a >= 0 && a < b * 0.8)) || a == b { a = min(a, 0); b = max(b, 0) }
                if a == b { b = a + 1 }
                // Both axes end on round numbers.
                let step = PlotScale.niceStep(a, b, PlotScale.intervals); rounded = step; a = (a / step + 1e-9).rounded(.down) * step; b = (b / step - 1e-9).rounded(.up) * step
            } else if a == b { a -= 43200; b += 43200 }
            var scale = reversed ? linear(b, a) : linear(a, b); scale.step = rounded; return scale
        }
    }
}

private struct ChartBody: View {
    let plan: ChartPlan, settings: ChartSettings

    private struct Side { var sets: [(set: _AxisSet, ticks: [Datum])] = [] }
    private func sets(_ choice: ChartSettings.AxisChoice) -> [_AxisSet] {
        switch choice { case .hidden: []; case .content(let make): make(); case .automatic: AxisMarks()._sets() }
    }
    private func ticks(_ sets: [_AxisSet], _ scale: PlotScale?) -> [(value: AxisValue, position: AxisMarkPosition, parts: [_AxisPart])] {
        guard let scale else { return [] }
        return sets.flatMap { set in let t = scale.ticks(set.values); return t.at.enumerated().map { let v = AxisValue(index: $0.offset, count: t.at.count, datum: $0.element, step: t.step, unit: t.unit); return (v, set.position, set.parts(v)) } }
    }
    @ViewBuilder private func label(_ part: _AxisPart, isCut: Bool = false) -> some View {
        if case .label(let view, _, let turn) = part.kind {
            view.font(part.font ?? ChartLook.labelFont).foregroundStyle(part.style ?? AnyShapeStyle(ChartLook.label)).lineLimit(isCut ? 1 : nil).fixedSize(horizontal: !isCut, vertical: true)
                .rotationEffect(.degrees(turn == .vertical ? 90 : turn == .verticalReversed ? -90 : 0)).offset(part.offset)
        }
    }

    var body: some View {
        let xs = ticks(sets(settings.xAxis), plan.x), ys = ticks(sets(settings.yAxis), plan.y)
        // Names beside bars that lie are over them, in the plot.
        let isNamed = plan.y.map { if case .category = $0.kind { true } else { false } } == true, inside = isNamed ? ys.filter { $0.position == .automatic } : []
        let showLegend = settings.legendView != nil || (settings.legend != .hidden && !plan.legend.isEmpty)
        VStack(alignment: .leading, spacing: 8) {
            if showLegend, settings.legendTop { legend }
            if let l = settings.yLabel { l.font(ChartLook.labelFont).foregroundStyle(ChartLook.label).frame(maxWidth: .infinity, alignment: .trailing)}
            ChartFrame {
                plot(xs, ys, inside)
                if !plan.pie {
                    row(xs.filter { $0.position == .top }).layoutValue(key: ChartFrame.Side.self, value: .top)
                    row(xs.filter { $0.position != .top }).layoutValue(key: ChartFrame.Side.self, value: .bottom)
                    column(ys.filter { $0.position == .leading }, .trailing).layoutValue(key: ChartFrame.Side.self, value: .leading)
                    column(ys.filter { $0.position != .leading && !(isNamed && $0.position == .automatic) }, .leading).layoutValue(key: ChartFrame.Side.self, value: .trailing)
                }
            }
            if let l = settings.xLabel { l.font(ChartLook.labelFont).foregroundStyle(ChartLook.label).frame(maxWidth: .infinity, alignment: .leading) }
            if showLegend, !settings.legendTop { legend.padding(.top, settings.xLabel == nil ? -3 : 0) }
        }
    }

    @ViewBuilder private var legend: some View {
        if let v = settings.legendView { v } else {
            HStack(spacing: 8) { ForEach(Array(plan.legend.enumerated()), id: \.offset) { _, e in HStack(spacing: 5) { Circle().fill(e.1).frame(width: 8, height: 8); Text(e.0).font(ChartLook.labelFont).foregroundStyle(ChartLook.label) } } }
        }
    }

    private func labels(_ ticks: [(value: AxisValue, position: AxisMarkPosition, parts: [_AxisPart])]) -> [(at: Datum, part: _AxisPart)] {
        ticks.flatMap { t in t.parts.filter { if case .label = $0.kind { true } else { false } }.map { (t.value.datum, $0) } }
    }
    /// The labels beside the plot, each centred on its value: as wide as the widest, `edge` the side the plot is on.
    @ViewBuilder private func column(_ ticks: [(value: AxisValue, position: AxisMarkPosition, parts: [_AxisPart])], _ edge: Edge.Set) -> some View {
        let labels = self.labels(ticks)
        if !labels.isEmpty {
            ZStack { ForEach(labels.indices, id: \.self) { label(labels[$0].part) } }.hidden().frame(minHeight: 0, maxHeight: .infinity)
                .overlay { GeometryReader { g in var s = plan.y; let _ = s?.length = g.size.height
                    ForEach(labels.indices, id: \.self) { i in if let p = s?.position(labels[i].at) { label(labels[i].part).frame(width: g.size.width, height: 0, alignment: edge == .leading ? .leading : .trailing).offset(y: p) } } } }
                .padding(edge, ChartLook.labelGap)
        }
    }
    /// The labels under or over the plot: a name in the middle of its place; a value after its line, cut where the plot ends.
    @ViewBuilder private func row(_ ticks: [(value: AxisValue, position: AxisMarkPosition, parts: [_AxisPart])]) -> some View {
        let labels = self.labels(ticks)
        if !labels.isEmpty {
            ZStack { ForEach(labels.indices, id: \.self) { label(labels[$0].part) } }.hidden().frame(minWidth: 0, maxWidth: .infinity)
                .overlay(alignment: .topLeading) { GeometryReader { g in var s = plan.x; let _ = s?.length = g.size.width; let named = (s?.band ?? 0) > 0
                    ForEach(labels.indices, id: \.self) { i in if let p = s?.position(labels[i].at) {
                        let next = labels.indices.contains(i + 1) ? s?.position(labels[i + 1].at) : nil
                        if named { label(labels[i].part).frame(width: 0, alignment: .center).offset(x: p) }
                        else if isCentered(labels[i].part) { label(labels[i].part).frame(width: 0, alignment: .center).offset(x: (p + (next ?? g.size.width)) / 2) }
                        else {
                            let room = g.size.width - p - ChartLook.labelGap
                            if room >= 1 { ViewThatFits(in: .horizontal) { label(labels[i].part); label(labels[i].part, isCut: true) }.frame(width: room, alignment: .leading).offset(x: p + ChartLook.labelGap) }
                        }
                    } } } }
                .padding(.vertical, ChartLook.labelGap / 2).offset(y: ChartLook.labelGap / 2)
        }
    }
    private func isCentered(_ part: _AxisPart) -> Bool { if case .label(_, let centered, _) = part.kind { centered } else { false } }

    private func plot(_ xs: [(value: AxisValue, position: AxisMarkPosition, parts: [_AxisPart])], _ ys: [(value: AxisValue, position: AxisMarkPosition, parts: [_AxisPart])], _ inside: [(value: AxisValue, position: AxisMarkPosition, parts: [_AxisPart])]) -> some View {
        let area = AnyView(GeometryReader { g in PlotArea(plan: plan, size: g.size, xs: xs.map { ($0.value.datum, $0.parts) }, ys: ys.map { ($0.value.datum, $0.parts) }, nameRoom: labels(inside).isEmpty ? 0 : ChartLook.labelRow)
            .overlay(alignment: .topLeading) { let names = labels(inside); var s = plan.y; let _ = s?.length = g.size.height
                ForEach(names.indices, id: \.self) { i in if let p = s?.position(names[i].at) { label(names[i].part).offset(x: ChartLook.labelGap, y: p - (s?.band ?? 0) / 2 + ChartLook.labelGap) } } } }.anchorPreference(key: PlotAnchorKey.self, value: .bounds) { $0 })
        return (settings.plot?(area) ?? area)
            .backgroundPreferenceValue(PlotAnchorKey.self) { anchor in GeometryReader { g in ZStack { ForEach(settings.backgrounds.indices, id: \.self) { settings.backgrounds[$0](proxy(anchor, g)) } }.frame(width: g.size.width, height: g.size.height) } }
            .overlayPreferenceValue(PlotAnchorKey.self) { anchor in GeometryReader { g in ZStack {
                if let select = settings.select { let p = proxy(anchor, g); Color.clear.contentShape(Rectangle()).gesture(DragGesture(minimumDistance: 0).onChanged { select(p, $0.location) }.onEnded { _ in select(p, nil) }) }
                ForEach(settings.overlays.indices, id: \.self) { settings.overlays[$0](proxy(anchor, g)) } }.frame(width: g.size.width, height: g.size.height) } }
    }
    private func proxy(_ anchor: Anchor<CGRect>?, _ g: GeometryProxy) -> ChartProxy {
        let size = anchor.map { g[$0].size } ?? g.size; var x = plan.x, y = plan.y; x?.length = size.width; y?.length = size.height
        return ChartProxy(x: x, y: y, anchor: anchor, plotSize: size)
    }
}

/// The plot, and the labels round it: each side as wide or as high as its labels.
private struct ChartFrame: Layout {
    enum Side: LayoutValueKey { case plot, top, bottom, leading, trailing; static var defaultValue: Side { .plot } }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { proposal.replacingUnspecifiedDimensions() }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        func ideal(_ side: Side) -> CGSize { subviews.filter { $0[Side.self] == side }.map { $0.sizeThatFits(.unspecified) }.reduce(.zero) { CGSize(width: max($0.width, $1.width), height: max($0.height, $1.height)) } }
        let leading = ideal(.leading).width, trailing = ideal(.trailing).width, top = ideal(.top).height, bottom = ideal(.bottom).height
        let plot = CGRect(x: bounds.minX + leading, y: bounds.minY + top, width: max(0, bounds.width - leading - trailing), height: max(0, bounds.height - top - bottom))
        for subview in subviews {
            let r = switch subview[Side.self] {
            case .plot: plot
            case .top: CGRect(x: plot.minX, y: bounds.minY, width: plot.width, height: top)
            case .bottom: CGRect(x: plot.minX, y: plot.maxY, width: plot.width, height: bottom)
            case .leading: CGRect(x: bounds.minX, y: plot.minY, width: leading, height: plot.height)
            case .trailing: CGRect(x: plot.maxX, y: plot.minY, width: trailing, height: plot.height)
            }
            subview.place(at: r.origin, proposal: ProposedViewSize(r.size))
        }
    }
}

/// The curves last drawn, by what they go through: a chart is worked out several times while the page round it settles,
/// and what strokes, measures and writes a path knows one it had.
@MainActor private enum Curves {
    struct Key: Hashable { let tops: [CGPoint], lows: [CGPoint], kind: InterpolationMethod.Kind }
    static var last: [Key: Path] = [:], current: [Key: Path] = [:]
    static func path(_ tops: [CGPoint], _ lows: [CGPoint], _ kind: InterpolationMethod.Kind, _ make: () -> Path) -> Path {
        let key = Key(tops: tops, lows: lows, kind: kind)
        if let kept = current[key] { return kept }
        let path = last[key] ?? make()
        if current.count >= 32 { last = current; current = [:] }
        current[key] = path
        return path
    }
}

/// The plot's drawing: the grid behind, the marks in the order they were written, their notes.
private struct PlotArea: View {
    let plan: ChartPlan, size: CGSize, xs: [(Datum, [_AxisPart])], ys: [(Datum, [_AxisPart])]
    /// Over a bar that lies, for its name.
    var nameRoom: CGFloat = 0
    private var x: PlotScale? { var s = plan.x; s?.length = size.width; return s }
    private var y: PlotScale? { var s = plan.y; s?.length = size.height; return s }
    private struct Drawn { let path: Path, style: AnyShapeStyle, stroke: StrokeStyle?, opacity: Double, blur: CGFloat, notes: [(_Mark.Note, CGRect)], view: (AnyView, CGPoint)? }

    var body: some View {
        let x = x, y = y, drawn = marks(x, y)
        ZStack(alignment: .topLeading) {
            grid(x, xs, vertical: true); grid(y, ys, vertical: false)
            ForEach(drawn.indices, id: \.self) { i in let d = drawn[i]
                Group { if let s = d.stroke { d.path.stroke(d.style, style: s) } else { d.path.fill(d.style) } }.opacity(d.opacity).blur(radius: d.blur)
                if let v = d.view { v.0.fixedSize().position(v.1) }
            }
            ForEach(drawn.indices, id: \.self) { i in ForEach(drawn[i].notes.indices, id: \.self) { n in note(drawn[i].notes[n].0, drawn[i].notes[n].1) } }
        }.frame(width: size.width, height: size.height, alignment: .topLeading)
    }

    @ViewBuilder private func grid(_ scale: PlotScale?, _ ticks: [(Datum, [_AxisPart])], vertical: Bool) -> some View {
        ForEach(ticks.indices, id: \.self) { i in
            if let p = scale?.position(ticks[i].0) {
                // Between names, a line stands at each name's start.
                let at = p - (scale?.band ?? 0) / 2
                ForEach(ticks[i].1.indices, id: \.self) { n in let part = ticks[i].1[n]
                    switch part.kind {
                    case .grid:
                        line(part, at, 0, vertical ? size.height : size.width, vertical)
                        if i == ticks.count - 1, let band = scale?.band, band > 0 { line(part, at + band, 0, vertical ? size.height : size.width, vertical) }
                    case .tick(let l):
                        // By itself, only the lines up the plot go on past it.
                        if let l = l ?? (vertical ? ChartLook.labelRow : nil) {
                            line(part, at, vertical ? size.height : size.width, l, vertical)
                            if i == ticks.count - 1, let band = scale?.band, band > 0 { line(part, at + band, vertical ? size.height : size.width, l, vertical) }
                        }
                    case .label: EmptyView()
                    }
                }
            }
        }
    }
    private func line(_ part: _AxisPart, _ at: CGFloat, _ from: CGFloat, _ length: CGFloat, _ vertical: Bool) -> some View {
        Path { q in q.move(to: vertical ? CGPoint(x: at, y: from) : CGPoint(x: from, y: at)); q.addLine(to: vertical ? CGPoint(x: at, y: from + length) : CGPoint(x: from + length, y: at)) }
            .stroke(part.style ?? AnyShapeStyle(ChartLook.grid), style: part.stroke ?? StrokeStyle(lineWidth: ChartLook.gridWidth, dash: vertical ? ChartLook.gridDash : [], dashPhase: from))
    }

    @ViewBuilder private func note(_ n: _Mark.Note, _ r: CGRect) -> some View {
        let v = n.content(r.size).fixedSize(), gap = n.spacing
        switch n.position {
        case .overlay: v.frame(width: r.width, height: r.height, alignment: n.alignment).offset(x: r.minX, y: r.minY)
        case .bottom, .bottomLeading, .bottomTrailing: v.frame(width: r.width, height: 0, alignment: .top).offset(x: r.minX, y: r.maxY + gap)
        case .leading: v.frame(width: 0, height: r.height, alignment: .trailing).offset(x: r.minX - gap, y: r.minY)
        case .trailing: v.frame(width: 0, height: r.height, alignment: .leading).offset(x: r.maxX + gap, y: r.minY)
        case .automatic, .top, .topLeading, .topTrailing: v.frame(width: r.width, height: 0, alignment: .bottom).offset(x: r.minX, y: r.minY - gap)
        }
    }

    private func marks(_ x: PlotScale?, _ y: PlotScale?) -> [Drawn] {
        if plan.pie { return sectors() }
        var out: [Drawn] = []
        // The marks one line joins, by the line.
        struct Line: Hashable { let kind: _Mark.Kind, group: String }
        var lines: [Line: [_Mark]] = [:]
        for m in plan.marks where m.kind == .line || m.kind == .area { lines[Line(kind: m.kind, group: m.group), default: []].append(m) }
        for m in plan.marks {
            let style = m.style ?? AnyShapeStyle(ChartLook.palette[0])
            func add(_ path: Path, stroke: StrokeStyle? = nil, frame: CGRect? = nil, view: (AnyView, CGPoint)? = nil) { out.append(Drawn(path: m.offset == .zero ? path : path.offsetBy(dx: m.offset.width, dy: m.offset.height), style: style, stroke: stroke, opacity: m.opacity, blur: m.blur, notes: m.notes.map { ($0, (frame ?? path.boundingRect).offsetBy(dx: m.offset.width, dy: m.offset.height)) }, view: view)) }
            // A channel's place, and the interval it covers.
            func center(_ c: _Mark.Channel?, _ s: PlotScale?) -> CGFloat? { guard let c, let a = s?.position(c.from) else { return nil }; return c.bin ? (a + (c.to.flatMap { s?.position($0) } ?? a)) / 2 : a }
            func extent(_ c: _Mark.Channel?, _ s: PlotScale?, _ full: CGFloat, _ d: MarkDimension) -> (CGFloat, CGFloat)? {
                guard let c else { return (0, full) }; guard let s, let a = s.position(c.from) else { return nil }
                if let to = c.to, let b = s.position(to), !c.bin { return (min(a, b), max(a, b)) }
                // (Over it, its name.)
                let names = full == size.height && s.band > 0 ? nameRoom : 0
                // An interval set at a number is a thin bar in the middle of it.
                let isThin = m.kind == .bar && s.band == 0 && !c.bin && (full == size.width ? m.y : m.x).map { $0.to != nil && !$0.bin && !m.isStacked } == true
                let mid = (center(c, s) ?? a) + names / 2, room = isThin ? ChartLook.thinBar / ChartLook.barShare : s.band > 0 ? s.band - names : c.bin ? abs((c.to.flatMap { s.position($0) } ?? a) - a) : full / CGFloat(max(1, Set(plan.marks.compactMap { (full == size.width ? $0.x : $0.y)?.from }).count))
                var w = d.length(of: room, automatic: room * ChartLook.barShare), from = mid - w / 2
                if let p = m.positionBy, let i = plan.positions.firstIndex(of: p) { w /= CGFloat(plan.positions.count); from += CGFloat(i) * w }
                return (from, from + w)
            }
            switch m.kind {
            case .bar, .rectangle:
                guard let h = extent(m.x, x, size.width, m.width), let v = extent(m.y, y, size.height, m.height) else { continue }
                let r = CGRect(x: h.0, y: v.0, width: h.1 - h.0, height: v.1 - v.0); add(m.corner.map { c in Path(roundedRect: r, cornerRadius: min(c, r.width / 2, r.height / 2)) } ?? ended(m, r), frame: r)
            case .rule:
                let stroke = m.line ?? StrokeStyle(lineWidth: 1)
                if let px = center(m.x, x), m.x?.to == nil || m.x?.bin == true { let v = m.y.flatMap { extent($0, y, size.height, .automatic) } ?? (0, size.height); add(Path { $0.move(to: CGPoint(x: px, y: v.0)); $0.addLine(to: CGPoint(x: px, y: v.1)) }, stroke: stroke) }
                else if let py = center(m.y, y) { let h = m.x.flatMap { extent($0, x, size.width, .automatic) } ?? (0, size.width); add(Path { $0.move(to: CGPoint(x: h.0, y: py)); $0.addLine(to: CGPoint(x: h.1, y: py)) }, stroke: stroke) }
            case .point:
                guard let px = center(m.x, x), let py = center(m.y, y) else { continue }
                symbol(m, CGPoint(x: px, y: py), add)
            case .line, .area:
                if let mine = lines.removeValue(forKey: Line(kind: m.kind, group: m.group)) {
                    let tops: [CGPoint] = mine.compactMap { n in center(n.x, x).flatMap { a in y?.position(m.kind == .area ? n.y!.to ?? n.y!.from : n.y!.from).map { CGPoint(x: a, y: $0) } } }
                    let kind = m.interpolation?.kind ?? .linear
                    if m.kind == .line { add(Curves.path(tops, [], kind) { Path { join(tops, kind, &$0, start: true) } }, stroke: m.line ?? StrokeStyle(lineWidth: ChartLook.lineWidth, lineCap: .round, lineJoin: .round)) }
                    else {
                        let lows: [CGPoint] = mine.compactMap { n in center(n.x, x).flatMap { a in (n.y!.to == nil ? y?.position(.number(0)) : y?.position(n.y!.from)).map { CGPoint(x: a, y: $0) } } }
                        add(Curves.path(tops, lows, kind) { Path { p in guard !tops.isEmpty else { return }; join(tops, kind, &p, start: true); if let l = lows.last { p.addLine(to: l) }; join(lows.reversed(), kind, &p, start: false); p.closeSubpath() } })
                    }
                }
                if m.kind == .line, m.symbol != nil || m.symbolView != nil, let px = center(m.x, x), let py = center(m.y, y) { symbol(m, CGPoint(x: px, y: py), add) }
                else if !m.notes.isEmpty, let px = center(m.x, x), let py = m.y.flatMap({ y?.position($0.to ?? $0.from) }) { add(Path(), frame: CGRect(x: px, y: py, width: 0, height: 0)) }
            case .sector: continue
            }
        }
        return out
    }

    /// A bar's far end is round, both of an interval's; what stands on another has none.
    private func ended(_ m: _Mark, _ r: CGRect) -> Path {
        let c = min(ChartLook.barCorner, r.width / 2, r.height / 2), isNegative = ((plan.upright ? m.y : m.x)?.to?.amount ?? 0) < 0
        guard m.kind == .bar, c > 0 else { return Path(r) }
        if !m.isStacked { return Path(roundedRect: r, cornerRadius: c) }
        guard m.isRoundEnded else { return Path(r) }
        let top = plan.upright && !isNegative ? c : 0, bottom = plan.upright && isNegative ? c : 0, right = !plan.upright && !isNegative ? c : 0, left = !plan.upright && isNegative ? c : 0
        return UnevenRoundedRectangle(topLeadingRadius: max(top, left), bottomLeadingRadius: max(bottom, left), bottomTrailingRadius: max(bottom, right), topTrailingRadius: max(top, right)).path(in: r)
    }

    private func symbol(_ m: _Mark, _ at: CGPoint, _ add: (Path, StrokeStyle?, CGRect?, (AnyView, CGPoint)?) -> Void) {
        if let v = m.symbolView { add(Path(), nil, CGRect(origin: at, size: .zero), (v, at)); return }
        // The size of a symbol is its area.
        let d = 2 * sqrt((m.area ?? ChartLook.symbolArea) / .pi), r = CGRect(x: at.x - d / 2, y: at.y - d / 2, width: d, height: d)
        add(m.symbol?(r) ?? Path(ellipseIn: r), nil, r, nil)
    }

    private func join(_ q: [CGPoint], _ kind: InterpolationMethod.Kind, _ p: inout Path, start: Bool) {
        guard let first = q.first else { return }
        if start { p.move(to: first) }
        guard q.count > 1 else { return }
        // The tangent at each point: Fritsch and Carlson's for a monotone curve, its neighbours' for a smooth one.
        var slope = [CGFloat](repeating: 0, count: q.count)
        let d = zip(q, q.dropFirst()).map { $1.x == $0.x ? 0 : ($1.y - $0.y) / ($1.x - $0.x) }
        if kind == .monotone {
            slope[0] = d[0]; slope[q.count - 1] = d.last!
            for i in 1..<max(1, q.count - 1) { if d[i - 1] * d[i] <= 0 { continue }; let a = abs(q[i].x - q[i - 1].x), b = abs(q[i + 1].x - q[i].x), w1 = 2 * b + a, w2 = b + 2 * a; slope[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]) }
        }
        for i in 1..<q.count {
            let a = q[i - 1], b = q[i], h = (b.x - a.x) / 3
            switch kind {
            case .linear: p.addLine(to: b)
            case .monotone: p.addCurve(to: b, control1: CGPoint(x: a.x + h, y: a.y + slope[i - 1] * h), control2: CGPoint(x: b.x - h, y: b.y - slope[i] * h))
            case .smooth: let o = q[max(0, i - 2)], n = q[min(q.count - 1, i + 1)]; p.addCurve(to: b, control1: CGPoint(x: a.x + (b.x - o.x) / 6, y: a.y + (b.y - o.y) / 6), control2: CGPoint(x: b.x - (n.x - a.x) / 6, y: b.y - (n.y - a.y) / 6))
            case .stepStart: p.addLine(to: CGPoint(x: a.x, y: b.y)); p.addLine(to: b)
            case .stepEnd: p.addLine(to: CGPoint(x: b.x, y: a.y)); p.addLine(to: b)
            case .stepCenter: let c = (a.x + b.x) / 2; p.addLine(to: CGPoint(x: c, y: a.y)); p.addLine(to: CGPoint(x: c, y: b.y)); p.addLine(to: b)
            }
        }
    }

    private func sectors() -> [Drawn] {
        let total = plan.marks.compactMap { $0.x?.from.amount }.reduce(0, +); guard total > 0 else { return [] }
        let full = min(size.width, size.height) / 2, c = CGPoint(x: size.width / 2, y: size.height / 2); var at = -Double.pi / 2
        return plan.marks.enumerated().compactMap { i, m in
            guard let v = m.x?.from.amount, v > 0 else { return nil }
            let end = at + v / total * 2 * .pi, outer = m.outer.length(of: full, automatic: full), inner = max(0, m.inner.length(of: outer, automatic: 0)); defer { at = end }
            // The gap between sectors is as wide at the rim as at the centre.
            let gap = outer > 0 ? Double(m.angularInset / outer) : 0, gapIn = inner > 0 ? Double(m.angularInset / inner) : 0
            let path = Path { p in
                p.addArc(center: c, radius: outer, startAngle: .radians(at + gap), endAngle: .radians(max(at + gap, end - gap)), clockwise: false)
                if inner > 0 { p.addArc(center: c, radius: inner, startAngle: .radians(max(at + gapIn, end - gapIn)), endAngle: .radians(at + gapIn), clockwise: true) } else { p.addLine(to: c) }
                p.closeSubpath()
            }
            let mid = (at + end) / 2, r = (outer + inner) / 2, where_ = CGRect(x: c.x + r * cos(mid), y: c.y + r * sin(mid), width: 0, height: 0)
            return Drawn(path: path, style: m.style ?? AnyShapeStyle(ChartLook.palette[i % ChartLook.palette.count]), stroke: nil, opacity: m.opacity, blur: m.blur, notes: m.notes.map { ($0, where_) }, view: nil)
        }
    }
}
