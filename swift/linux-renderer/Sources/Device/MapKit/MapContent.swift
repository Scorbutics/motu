// SwiftUI's Map as iOS 17 has it, by hand: content declared in a builder (markers, annotations, lines and areas) over
// the ground MapView.swift draws, a position the app gives or reads, and a selection. No tiles, names or 3D here.
public import CoreLocation
public import Foundation
@_spi(Headless) import OpenSwiftUICore
public import SwiftUI
public import UIKit

// MARK: - Content

/// A protocol used to construct map content such as controls, markers, annotations, etc.
@MainActor @preconcurrency
public protocol MapContent {
    associatedtype Body: MapContent
    @MapContentBuilder @MainActor @preconcurrency var body: Self.Body { get }
}
@MainActor @preconcurrency
public protocol DynamicMapContent: MapContent {
    associatedtype Data: Collection
    var data: Self.Data { get }
}

/// What a content draws itself, in place of a body.
@MainActor @preconcurrency
protocol DrawnMapContent { func marks(_ style: MapMark.Style) -> [MapMark] }

/// One thing on a map.
struct MapMark {
    struct Style {
        var tint: AnyShapeStyle?, stroke: AnyShapeStyle?, strokeStyle = StrokeStyle(lineWidth: 1), tag: AnyHashable?, titles = true
    }
    enum Shape {
        case balloon(title: AnyView?, icon: AnyView?)
        case view(AnyView, title: AnyView?, anchor: UnitPoint)
        case line([MKMapPoint], isArea: Bool)
        case circle(CLLocationCoordinate2D, meters: Double)
    }
    var shape: Shape
    var place: MKMapPoint?
    var style: Style

    @MainActor static func of<C: MapContent>(_ content: C, _ style: Style) -> [MapMark] {
        if let drawn = content as? any DrawnMapContent { return drawn.marks(style) }
        return C.Body.self == Never.self ? [] : of(content.body, style)
    }

    /// What an automatic position frames.
    var bounds: MKMapRect {
        switch shape {
        case let .line(points, _): return Behaviour.bounds(points)
        case let .circle(center, meters):
            let c = Mercator.point(center), r = meters * Mercator.pointsPerMeter(center.latitude)
            return MKMapRect(origin: MKMapPoint(x: c.x - r, y: c.y - r), size: MKMapSize(width: 2 * r, height: 2 * r))
        default: return place.map { MKMapRect(origin: $0, size: MKMapSize(width: 0, height: 0)) } ?? .null
        }
    }
}

extension Never: MapContent {}
extension MapContent where Body == Never { public var body: Never { fatalError("\(Self.self) has no body") } }

public struct EmptyMapContent: MapContent, DrawnMapContent {
    public init() {}
    public typealias Body = Never
    func marks(_ style: MapMark.Style) -> [MapMark] { [] }
}
public struct AnyMapContent: MapContent, DrawnMapContent {
    private let of: @MainActor (MapMark.Style) -> [MapMark]
    public init<Content: MapContent>(_ base: Content) { of = { MapMark.of(base, $0) } }
    public typealias Body = Never
    func marks(_ style: MapMark.Style) -> [MapMark] { of(style) }
}
public struct TupleMapContent<T>: MapContent, DrawnMapContent {
    public var value: T
    let each: @MainActor (MapMark.Style) -> [MapMark]
    public typealias Body = Never
    func marks(_ style: MapMark.Style) -> [MapMark] { each(style) }
}
public struct _ConditionalMapContent<TrueContent: MapContent, FalseContent: MapContent>: MapContent, DrawnMapContent {
    enum Storage { case first(TrueContent), second(FalseContent) }
    let storage: Storage
    public typealias Body = Never
    func marks(_ style: MapMark.Style) -> [MapMark] {
        switch storage {
        case let .first(content): MapMark.of(content, style)
        case let .second(content): MapMark.of(content, style)
        }
    }
}
extension Optional: MapContent, DrawnMapContent where Wrapped: MapContent {
    func marks(_ style: MapMark.Style) -> [MapMark] { map { MapMark.of($0, style) } ?? [] }
}
extension Group: MapContent, DrawnMapContent where Content: MapContent {
    @MainActor public init(@MapContentBuilder content: () -> Content) { self = Self._make(content: content()) }
    func marks(_ style: MapMark.Style) -> [MapMark] { MapMark.of(groupedContent, style) }
}
extension ForEach: MapContent, DrawnMapContent where Content: MapContent {
    func marks(_ style: MapMark.Style) -> [MapMark] { data.flatMap { MapMark.of(content($0), style) } }
}
extension ForEach: DynamicMapContent where Content: MapContent {}
extension ForEach where Content: MapContent {
    @MainActor public init(_ data: Data, @MapContentBuilder content: @escaping (Data.Element) -> Content) where ID == Data.Element.ID, Data.Element: Identifiable { self.init(data, id: \.id, of: content) }
    @MainActor public init(_ data: Data, id: KeyPath<Data.Element, ID>, @MapContentBuilder content: @escaping (Data.Element) -> Content) { self.init(data, id: id, of: content) }
    @MainActor public init(_ data: Range<Int>, @MapContentBuilder content: @escaping (Int) -> Content) where Data == Range<Int>, ID == Int { self.init(data, id: \.self, of: content) }
}

@resultBuilder public struct MapContentBuilder {
    public static func buildExpression<Content: MapContent>(_ content: Content) -> Content { content }
    public static func buildBlock() -> EmptyMapContent { EmptyMapContent() }
    public static func buildBlock<C: MapContent>(_ content: C) -> C { content }
    public static func buildIf<Content: MapContent>(_ content: Content?) -> Content? { content }
    public static func buildEither<TrueContent: MapContent, FalseContent: MapContent>(first: TrueContent) -> _ConditionalMapContent<TrueContent, FalseContent> { .init(storage: .first(first)) }
    public static func buildEither<TrueContent: MapContent, FalseContent: MapContent>(second: FalseContent) -> _ConditionalMapContent<TrueContent, FalseContent> { .init(storage: .second(second)) }
    @MainActor public static func buildLimitedAvailability(_ content: any MapContent) -> some MapContent { AnyMapContent(content) }
    public static func buildBlock<each Content: MapContent>(_ content: repeat each Content) -> TupleMapContent<(repeat each Content)> {
        TupleMapContent(value: (repeat each content), each: { style in
            var all: [MapMark] = []
            repeat all += MapMark.of(each content, style)
            return all
        })
    }
}

// MARK: - Modifiers

public protocol _MapContentModifier {}
public struct _MapStyleModifier: _MapContentModifier { let change: (inout MapMark.Style) -> Void }
extension ModifiedContent: MapContent, DrawnMapContent where Content: MapContent, Modifier: _MapContentModifier {
    func marks(_ style: MapMark.Style) -> [MapMark] {
        var style = style
        (modifier as? _MapStyleModifier)?.change(&style)
        return MapMark.of(content, style)
    }
}
extension MapContent {
    private func styled(_ change: @escaping (inout MapMark.Style) -> Void) -> ModifiedContent<Self, _MapStyleModifier> { ModifiedContent(content: self, modifier: _MapStyleModifier(change: change)) }
    // The nearest to the content is the one it has.
    public func tint<S: ShapeStyle>(_ tint: S) -> some MapContent { styled { $0.tint = AnyShapeStyle(tint) } }
    public func foregroundStyle(_ content: some ShapeStyle) -> some MapContent { styled { $0.tint = AnyShapeStyle(content) } }
    public func annotationTitles(_ visibility: Visibility) -> some MapContent { styled { $0.titles = visibility != .hidden } }
    public func annotationSubtitles(_ visibility: Visibility) -> some MapContent { styled { _ in } }
    public func tag<V: Hashable>(_ tag: V) -> some MapContent { styled { $0.tag = AnyHashable(tag) } }
    public func stroke(_ content: some ShapeStyle, lineWidth: CGFloat = 1) -> some MapContent { styled { $0.stroke = AnyShapeStyle(content); $0.strokeStyle = StrokeStyle(lineWidth: lineWidth) } }
    public func stroke(lineWidth: CGFloat = 1) -> some MapContent { styled { $0.stroke = $0.stroke ?? AnyShapeStyle(.tint); $0.strokeStyle = StrokeStyle(lineWidth: lineWidth) } }
    public func stroke(_ content: some ShapeStyle, style: StrokeStyle) -> some MapContent { styled { $0.stroke = AnyShapeStyle(content); $0.strokeStyle = style } }
    public func strokeStyle(style: StrokeStyle) -> some MapContent { styled { $0.strokeStyle = style } }
    public func mapOverlayLevel(level: MKOverlayLevel) -> some MapContent { styled { _ in } }
}

// MARK: - What is on a map

/// A balloon that points at a place, its title under it.
public struct Marker<Label: View>: MapContent, DrawnMapContent {
    let coordinate: CLLocationCoordinate2D, title: AnyView?, icon: AnyView?
    public typealias Body = Never
    func marks(_ style: MapMark.Style) -> [MapMark] { [MapMark(shape: .balloon(title: style.titles ? title : nil, icon: icon), place: Mercator.point(coordinate), style: style)] }

    public init(coordinate: CLLocationCoordinate2D, @ViewBuilder label: () -> Label) {
        self.coordinate = coordinate
        let label = label()
        if label is Text { (title, icon) = (AnyView(label), nil) }
        else if label is Image { (title, icon) = (nil, AnyView(label)) }
        else { (title, icon) = (AnyView(label.labelStyle(.titleOnly)), AnyView(label.labelStyle(.iconOnly))) }
    }
}
extension Marker where Label == Text {
    public init(_ titleKey: LocalizedStringKey, coordinate: CLLocationCoordinate2D) { self.init(coordinate: coordinate) { Text(titleKey) } }
    @_disfavoredOverload public init<S: StringProtocol>(_ title: S, coordinate: CLLocationCoordinate2D) { self.init(coordinate: coordinate) { Text(title) } }
    public init(item: MKMapItem) { self.init(coordinate: item.placemark.coordinate) { Text(item.name ?? "") } }
}
extension Marker where Label == SwiftUI.Label<Text, Text> {
    public init(_ titleKey: LocalizedStringKey, monogram: Text, coordinate: CLLocationCoordinate2D) { self.init(coordinate: coordinate) { SwiftUI.Label { Text(titleKey) } icon: { monogram } } }
    @_disfavoredOverload public init<S: StringProtocol>(_ title: S, monogram: Text, coordinate: CLLocationCoordinate2D) { self.init(coordinate: coordinate) { SwiftUI.Label { Text(title) } icon: { monogram } } }
}
extension Marker where Label == SwiftUI.Label<Text, Image> {
    public init(_ titleKey: LocalizedStringKey, systemImage: String, coordinate: CLLocationCoordinate2D) { self.init(coordinate: coordinate) { SwiftUI.Label(titleKey, systemImage: systemImage) } }
    @_disfavoredOverload public init<S: StringProtocol>(_ title: S, systemImage: String, coordinate: CLLocationCoordinate2D) { self.init(coordinate: coordinate) { SwiftUI.Label(title, systemImage: systemImage) } }
    public init(_ titleKey: LocalizedStringKey, image: String, coordinate: CLLocationCoordinate2D) { self.init(coordinate: coordinate) { SwiftUI.Label(titleKey, image: image) } }
    @_disfavoredOverload public init<S: StringProtocol>(_ title: S, image: String, coordinate: CLLocationCoordinate2D) { self.init(coordinate: coordinate) { SwiftUI.Label(title, image: image) } }
}

/// A view of the app's at a place, its title under it.
public struct Annotation<Label: View, Content: View>: MapContent, DrawnMapContent {
    let coordinate: CLLocationCoordinate2D, anchor: UnitPoint, content: Content, label: Label
    public typealias Body = Never
    func marks(_ style: MapMark.Style) -> [MapMark] { [MapMark(shape: .view(AnyView(content), title: style.titles ? AnyView(label) : nil, anchor: anchor), place: Mercator.point(coordinate), style: style)] }

    public init(coordinate: CLLocationCoordinate2D, anchor: UnitPoint = .center, accessoryAnchor: UnitPoint, @ViewBuilder content: () -> Content, @ViewBuilder label: () -> Label) { self.init(coordinate: coordinate, anchor: anchor, content: content, label: label) }
    public init(coordinate: CLLocationCoordinate2D, anchor: UnitPoint = .center, @ViewBuilder content: () -> Content, @ViewBuilder label: () -> Label) { (self.coordinate, self.anchor, self.content, self.label) = (coordinate, anchor, content(), label()) }
}
extension Annotation where Label == Text {
    public init(_ titleKey: LocalizedStringKey, coordinate: CLLocationCoordinate2D, anchor: UnitPoint = .center, @ViewBuilder content: () -> Content) { self.init(coordinate: coordinate, anchor: anchor, content: content) { Text(titleKey) } }
    @_disfavoredOverload public init<S: StringProtocol>(_ title: S, coordinate: CLLocationCoordinate2D, anchor: UnitPoint = .center, @ViewBuilder content: () -> Content) { self.init(coordinate: coordinate, anchor: anchor, content: content) { Text(title) } }
    public init(item: MKMapItem, anchor: UnitPoint = .center, accessoryAnchor: UnitPoint = .center, @ViewBuilder content: () -> Content) { self.init(coordinate: item.placemark.coordinate, anchor: anchor, content: content) { Text(item.name ?? "") } }
}

public struct MapCircle: MapContent, DrawnMapContent {
    let center: CLLocationCoordinate2D, radius: Double
    public typealias Body = Never
    func marks(_ style: MapMark.Style) -> [MapMark] { [MapMark(shape: .circle(center, meters: radius), place: nil, style: style)] }
    public init(center coordinate: CLLocationCoordinate2D, radius: CLLocationDistance) { center = coordinate; self.radius = radius }
    public init(mapRect: MKMapRect) {
        center = Mercator.coordinate(MKMapPoint(x: mapRect.origin.x + mapRect.size.width / 2, y: mapRect.origin.y + mapRect.size.height / 2))
        radius = mapRect.size.width / 2 / Mercator.pointsPerMeter(center.latitude)
    }
}
public struct MapPolygon: MapContent, DrawnMapContent {
    let points: [MKMapPoint]
    public typealias Body = Never
    func marks(_ style: MapMark.Style) -> [MapMark] { [MapMark(shape: .line(points, isArea: true), place: nil, style: style)] }
    public init(coordinates: [CLLocationCoordinate2D]) { points = coordinates.map(Mercator.point) }
    public init(points: [MKMapPoint]) { self.points = points }
    public init(_ polygon: MKPolygon) { points = polygon.motuPoints }
}
public struct MapPolyline: MapContent, DrawnMapContent {
    public struct ContourStyle: Sendable {
        public static var straight: ContourStyle { .init() }
        public static var geodesic: ContourStyle { .init() }
    }
    let points: [MKMapPoint]
    public typealias Body = Never
    func marks(_ style: MapMark.Style) -> [MapMark] { [MapMark(shape: .line(points, isArea: false), place: nil, style: style)] }
    public init(coordinates: [CLLocationCoordinate2D], contourStyle: ContourStyle = .straight) { points = coordinates.map(Mercator.point) }
    public init(points: [MKMapPoint], contourStyle: ContourStyle = .straight) { self.points = points }
    public init(_ polyline: MKPolyline) { points = polyline.motuPoints }
    public init(_ route: MKRoute) { points = route.polyline.motuPoints }
}

/// Where the user is, which nobody knows here: nothing is drawn.
public struct UserAnnotation<Content: View>: MapContent, DrawnMapContent {
    public typealias Body = Never
    func marks(_ style: MapMark.Style) -> [MapMark] { [] }
    public init(anchor: UnitPoint = .center) where Content == EmptyView {}
    public init() where Content == DefaultUserAnnotationContent {}
    public init(anchor: UnitPoint = .center, @ViewBuilder content: @escaping () -> Content) {}
    public init(anchor: UnitPoint = .center, @ViewBuilder content: @escaping (UserLocation) -> Content) {}
}
public struct DefaultUserAnnotationContent: View { public init() {}; public var body: some View { EmptyView() } }
public struct UserLocation { public var location: CLLocation? { nil }; public var heading: CLHeading? { nil } }

// MARK: - Where a map looks

public struct MapCamera: Equatable, Sendable {
    public var centerCoordinate: CLLocationCoordinate2D, distance: Double, heading: Double, pitch: Double
    public init(centerCoordinate: CLLocationCoordinate2D, distance: Double, heading: Double = 0, pitch: Double = 0) { (self.centerCoordinate, self.distance, self.heading, self.pitch) = (centerCoordinate, distance, heading, pitch) }
    public init(_ camera: MKMapCamera) { self.init(centerCoordinate: camera.centerCoordinate, distance: camera.centerCoordinateDistance, heading: camera.heading, pitch: Double(camera.pitch)) }
    public static func == (a: MapCamera, b: MapCamera) -> Bool {
        a.centerCoordinate.latitude == b.centerCoordinate.latitude && a.centerCoordinate.longitude == b.centerCoordinate.longitude && a.distance == b.distance && a.heading == b.heading && a.pitch == b.pitch
    }

    /// The height a camera sees, straight down through 30 degrees.
    private static let seen = 2 * tan(15 * Double.pi / 180)
    var rect: MKMapRect {
        let c = Mercator.point(centerCoordinate), side = distance * Self.seen * Mercator.pointsPerMeter(centerCoordinate.latitude)
        return MKMapRect(origin: MKMapPoint(x: c.x - side / 2, y: c.y - side / 2), size: MKMapSize(width: side, height: side))
    }
    init(framing rect: MKMapRect) {
        let center = Mercator.coordinate(MKMapPoint(x: rect.origin.x + rect.size.width / 2, y: rect.origin.y + rect.size.height / 2))
        self.init(centerCoordinate: center, distance: rect.size.height / Mercator.pointsPerMeter(center.latitude) / Self.seen)
    }
}
public struct MapCameraBounds {
    public init(centerCoordinateBounds: MKCoordinateRegion, minimumDistance: Double? = nil, maximumDistance: Double? = nil) {}
    public init(centerCoordinateBounds: MKMapRect, minimumDistance: Double? = nil, maximumDistance: Double? = nil) {}
    public init(minimumDistance: Double? = nil, maximumDistance: Double? = nil) {}
}
public struct MapCameraPosition: Equatable {
    fileprivate enum Kind { case automatic, camera(MapCamera), rect(MKMapRect), item(MKMapItem), user(heading: Bool) }
    fileprivate var kind: Kind
    public private(set) var region: MKCoordinateRegion?
    private var fallback: [MapCameraPosition] = []
    public fileprivate(set) var positionedByUser = false
    public private(set) var allowsAutomaticPitch = false
    fileprivate init(kind: Kind) { self.kind = kind }

    public static var automatic: MapCameraPosition { .init(kind: .automatic) }
    public static func camera(_ camera: MapCamera) -> MapCameraPosition { .init(kind: .camera(camera)) }
    public static func region(_ region: MKCoordinateRegion) -> MapCameraPosition { var p = MapCameraPosition(kind: .rect(Mercator.rect(region))); p.region = region; return p }
    public static func rect(_ rect: MKMapRect) -> MapCameraPosition { .init(kind: .rect(rect)) }
    public static func item(_ item: MKMapItem, allowsAutomaticPitch: Bool = true) -> MapCameraPosition { var p = MapCameraPosition(kind: .item(item)); p.allowsAutomaticPitch = allowsAutomaticPitch; return p }
    public static func userLocation(followsHeading: Bool = false, fallback: MapCameraPosition) -> MapCameraPosition { var p = MapCameraPosition(kind: .user(heading: followsHeading)); p.fallback = [fallback]; return p }

    public var camera: MapCamera? { if case let .camera(camera) = kind { camera } else { nil } }
    public var rect: MKMapRect? { if region == nil, case let .rect(rect) = kind { rect } else { nil } }
    public var item: MKMapItem? { if case let .item(item) = kind { item } else { nil } }
    public var followsUserLocation: Bool { if case .user = kind { true } else { false } }
    public var followsUserHeading: Bool { if case let .user(heading) = kind { heading } else { false } }
    public var fallbackPosition: MapCameraPosition? { fallback.first }

    public static func == (a: Self, b: Self) -> Bool {
        guard a.positionedByUser == b.positionedByUser, a.fallback == b.fallback else { return false }
        return switch (a.kind, b.kind) {
        case (.automatic, .automatic): true
        case let (.camera(a), .camera(b)): a == b
        case let (.rect(a), .rect(b)): a.origin.x == b.origin.x && a.origin.y == b.origin.y && a.size.width == b.size.width && a.size.height == b.size.height
        case let (.item(a), .item(b)): a === b
        case let (.user(a), .user(b)): a == b
        default: false
        }
    }

    /// The part of the world to show; nobody knows where the user is.
    func frame(_ marks: [MapMark]) -> MapFrame {
        switch kind {
        case let .camera(camera): return MapFrame(rect: camera.rect)
        case let .rect(rect): return MapFrame(rect: rect)
        case let .item(item): return Self.around([MKMapRect(origin: Mercator.point(item.placemark.coordinate), size: MKMapSize(width: 0, height: 0))])
        case .user: return fallback.first?.frame(marks) ?? .initial
        case .automatic: return marks.isEmpty ? .initial : Self.around(marks.map(\.bounds))
        }
    }
    /// Everything there is with some room, or a neighbourhood around the one place there is.
    private static func around(_ rects: [MKMapRect]) -> MapFrame {
        let all = Behaviour.bounds(rects.flatMap { [$0.origin, MKMapPoint(x: $0.origin.x + $0.size.width, y: $0.origin.y + $0.size.height)] })
        let least = Mercator.world / 40_000, w = max(all.size.width, least), h = max(all.size.height, least)
        return MapFrame(rect: MKMapRect(origin: MKMapPoint(x: all.origin.x + (all.size.width - w) / 2, y: all.origin.y + (all.size.height - h) / 2), size: MKMapSize(width: w, height: h)), insets: UIEdgeInsets(top: 40, left: 40, bottom: 40, right: 40))
    }
}
public struct MapCameraUpdateContext { public let camera: MapCamera, region: MKCoordinateRegion, rect: MKMapRect }
public struct MapCameraUpdateFrequency: Sendable {
    let isContinuous: Bool
    public static var onEnd: MapCameraUpdateFrequency { .init(isContinuous: false) }
    public static var continuous: MapCameraUpdateFrequency { .init(isContinuous: true) }
}

// MARK: - The map

public protocol MapSelectable: Hashable {
    var feature: MapFeature? { get }
    init(_ feature: MapFeature?)
}
public struct MapFeature: Hashable, Sendable {
    public struct FeatureKind: Hashable, Sendable {
        private let n: Int
        public static var pointOfInterest: FeatureKind { .init(n: 0) }
        public static var territory: FeatureKind { .init(n: 1) }
        public static var physicalFeature: FeatureKind { .init(n: 2) }
    }
    public var kind: FeatureKind
    public var title: String?
}
extension Never: MapSelectable {
    public var feature: MapFeature? { nil }
    public init(_ feature: MapFeature?) { fatalError("Never is no feature") }
}
public struct MapSelection<SelectionValue: Hashable>: MapSelectable {
    public private(set) var value: SelectionValue?, feature: MapFeature?
    public init(_ value: SelectionValue) { self.value = value }
    public init(_ feature: MapFeature?) { self.feature = feature }
}

/// What a map's modifiers ask of it, held by reference: it is the same through an update.
final class MapWatchers {
    var camera: [ObjectIdentifier: (isContinuous: Bool, tell: (MapCameraUpdateContext) -> Void)] = [:]
    var scale: MapScale?
    func tell(_ rect: MKMapRect, isEnd: Bool) {
        let context = MapCameraUpdateContext(camera: MapCamera(framing: rect), region: Mercator.region(rect), rect: rect)
        for one in camera.values where isEnd || one.isContinuous { one.tell(context) }
    }
}
private struct MapWatchersKey: EnvironmentKey { nonisolated(unsafe) static let defaultValue: [MapWatchers] = [] }
private struct MapStyleKey: EnvironmentKey { static let defaultValue = MapStyle.standard }
private struct MapControlsKey: EnvironmentKey { nonisolated(unsafe) static let defaultValue: MapControlsBox? = nil }
final class MapControlsBox { var content = AnyView(EmptyView()) }
extension EnvironmentValues {
    fileprivate var mapWatchers: [MapWatchers] { get { self[MapWatchersKey.self] } set { self[MapWatchersKey.self] = newValue } }
    fileprivate var mapStyle: MapStyle { get { self[MapStyleKey.self] } set { self[MapStyleKey.self] = newValue } }
    fileprivate var mapControls: MapControlsBox? { get { self[MapControlsKey.self] } set { self[MapControlsKey.self] = newValue } }
}

public struct MapContentView<SelectionValue: Hashable, Content: MapContent>: View {
    let content: Content, position: Binding<MapCameraPosition>?, initial: MapCameraPosition, modes: MapInteractionModes
    var select: ((AnyHashable?) -> Void)?, isSelected: (AnyHashable) -> Bool = { _ in false }

    /// Where the user has moved the map to, and from what position.
    @State private var moved: (rect: MKMapRect, from: MapCameraPosition)?
    @State private var start: MKMapRect?
    @Environment(\.mapWatchers) private var watchers
    @Environment(\.mapStyle) private var style
    @Environment(\.mapControls) private var controls

    public var body: some View {
        let marks = MapMark.of(content, .init()), asked = position?.wrappedValue ?? initial
        GeometryReader { proxy in
            let scale = MapScale(moved.flatMap { $0.from == asked ? MapFrame(rect: $0.rect) : nil } ?? asked.frame(marks), in: proxy.size)
            let _ = watchers.forEach { $0.scale = scale }
            ZStack(alignment: .topLeading) {
                MapGround(scale: scale, isSatellite: style.isSatellite)
                ForEach(marks.indices, id: \.self) { i in MapMarkView(mark: marks[i], scale: scale, isSelected: marks[i].style.tag.map(isSelected) ?? false, select: select) }
                if let controls { VStack(alignment: .trailing, spacing: 8) { controls.content }.padding(8).frame(maxWidth: .infinity, alignment: .trailing) }
            }
            .contentShape(Rectangle())
            .onTapGesture { select?(nil) }
            .gesture(drag(scale, asked), including: modes.contains(.pan) ? .all : .subviews)
            .onAppear { watchers.forEach { $0.tell(scale.rect, isEnd: true) } }
        }
        .clipped()
    }

    private func drag(_ scale: MapScale, _ asked: MapCameraPosition) -> some Gesture {
        DragGesture(minimumDistance: 10)
            .onChanged { value in
                let from = start ?? scale.rect
                if start == nil { start = from }
                let rect = MKMapRect(origin: MKMapPoint(x: from.origin.x - Double(value.translation.width) / scale.k, y: from.origin.y - Double(value.translation.height) / scale.k), size: from.size)
                moved = (rect, asked)
                watchers.forEach { $0.tell(rect, isEnd: false) }
            }
            .onEnded { _ in
                start = nil
                guard let rect = moved?.rect else { return }
                if let position {
                    var now = MapCameraPosition.rect(rect)
                    now.positionedByUser = true
                    position.wrappedValue = now
                }
                watchers.forEach { $0.tell(rect, isEnd: true) }
            }
    }
}
extension MapScale {
    /// The part of the world the view has.
    var rect: MKMapRect {
        MKMapRect(origin: MKMapPoint(x: middle.x - Double(center.x) / k, y: middle.y - Double(center.y) / k), size: MKMapSize(width: Double(size.width) / k, height: Double(size.height) / k))
    }
    func place(_ point: CGPoint) -> MKMapPoint { MKMapPoint(x: middle.x + Double(point.x - center.x) / k, y: middle.y + Double(point.y - center.y) / k) }
}

private struct MapMarkView: View {
    let mark: MapMark, scale: MapScale, isSelected: Bool, select: ((AnyHashable?) -> Void)?

    var body: some View {
        switch mark.shape {
        case let .balloon(title, icon):
            let at = scale(mark.place!)
            tappable(balloon(title, icon).scaleEffect(isSelected ? 1.5 : 1, anchor: .bottom)).position(x: at.x, y: at.y - 14)
        case let .view(view, title, anchor):
            let at = scale(mark.place!)
            tappable(view.overlay(alignment: .bottom) { title.map { $0.font(.system(size: 11, weight: .semibold)).fixedSize().alignmentGuide(.bottom) { $0[.top] - 2 } } })
                .modifier(Anchored(at: at, anchor: anchor))
        case let .line(points, isArea):
            let path = Path { path in path.addLines(points.map { scale($0) }); if isArea { path.closeSubpath() } }
            area(path, isArea: isArea)
        case let .circle(center, meters):
            let c = scale(center), r = CGFloat(meters * Mercator.pointsPerMeter(center.latitude) * scale.k)
            area(Path(ellipseIn: CGRect(x: c.x - r, y: c.y - r, width: 2 * r, height: 2 * r)), isArea: true)
        }
    }

    @ViewBuilder private func tappable(_ view: some View) -> some View {
        if let select, let tag = mark.style.tag { view.onTapGesture { select(tag) } } else { view }
    }
    private func balloon(_ title: AnyView?, _ icon: AnyView?) -> some View {
        Circle().fill(mark.style.tint ?? AnyShapeStyle(.red))
            .overlay((icon ?? AnyView(Image(systemName: "mappin"))).font(.system(size: 14, weight: .semibold)).foregroundStyle(.white))
            .frame(width: 28, height: 28)
            .overlay(alignment: .top) { title.map { $0.font(.system(size: 11, weight: .semibold)).lineLimit(1).fixedSize().offset(y: 30) } }
            .accessibilityElement(children: .combine)
    }
    @ViewBuilder private func area(_ path: Path, isArea: Bool) -> some View {
        ZStack(alignment: .topLeading) {
            if isArea { path.fill(mark.style.tint ?? AnyShapeStyle(.tint)) }
            if let stroke = mark.style.stroke ?? (isArea ? nil : AnyShapeStyle(.tint)) { path.stroke(stroke, style: mark.style.strokeStyle) }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
private struct Anchored: ViewModifier {
    let at: CGPoint, anchor: UnitPoint
    func body(content: Content) -> some View {
        content.fixedSize()
            .alignmentGuide(.leading) { $0.width * anchor.x - at.x }
            .alignmentGuide(.top) { $0.height * anchor.y - at.y }
    }
}

extension Map {
    init<V: Hashable, C: MapContent>(_ content: C, _ position: Binding<MapCameraPosition>?, _ initial: MapCameraPosition, _ modes: MapInteractionModes, _ selection: Binding<V?>? = nil) where Content == MapContentView<V, C> {
        self.init(view: MapContentView<V, C>(
            content: content, position: position, initial: initial, modes: modes,
            select: selection.map { selection in { tag in if tag == nil || tag?.base is V { selection.wrappedValue = tag?.base as? V } } },
            isSelected: { tag in selection?.wrappedValue.map { AnyHashable($0) == tag } ?? false }))
    }
    public init(bounds: MapCameraBounds? = nil, interactionModes: MapInteractionModes = .all, scope: Namespace.ID? = nil) where Content == MapContentView<Never, EmptyMapContent> { self.init(EmptyMapContent(), nil, .automatic, interactionModes) }
    public init<C: MapContent>(bounds: MapCameraBounds? = nil, interactionModes: MapInteractionModes = .all, scope: Namespace.ID? = nil, @MapContentBuilder content: () -> C) where Content == MapContentView<Never, C> { self.init(content(), nil, .automatic, interactionModes) }
    public init(initialPosition: MapCameraPosition, bounds: MapCameraBounds? = nil, interactionModes: MapInteractionModes = .all, scope: Namespace.ID? = nil) where Content == MapContentView<Never, EmptyMapContent> { self.init(EmptyMapContent(), nil, initialPosition, interactionModes) }
    public init<C: MapContent>(initialPosition: MapCameraPosition, bounds: MapCameraBounds? = nil, interactionModes: MapInteractionModes = .all, scope: Namespace.ID? = nil, @MapContentBuilder content: () -> C) where Content == MapContentView<Never, C> { self.init(content(), nil, initialPosition, interactionModes) }
    public init(position: Binding<MapCameraPosition>, bounds: MapCameraBounds? = nil, interactionModes: MapInteractionModes = .all, scope: Namespace.ID? = nil) where Content == MapContentView<Never, EmptyMapContent> { self.init(EmptyMapContent(), position, .automatic, interactionModes) }
    public init<C: MapContent>(position: Binding<MapCameraPosition>, bounds: MapCameraBounds? = nil, interactionModes: MapInteractionModes = .all, scope: Namespace.ID? = nil, @MapContentBuilder content: () -> C) where Content == MapContentView<Never, C> { self.init(content(), position, .automatic, interactionModes) }
    public init<SelectedValue: Hashable>(bounds: MapCameraBounds? = nil, interactionModes: MapInteractionModes = .all, selection: Binding<SelectedValue?>, scope: Namespace.ID? = nil) where Content == MapContentView<SelectedValue, EmptyMapContent> { self.init(EmptyMapContent(), nil, .automatic, interactionModes, selection) }
    public init<SelectedValue: Hashable, C: MapContent>(bounds: MapCameraBounds? = nil, interactionModes: MapInteractionModes = .all, selection: Binding<SelectedValue?>, scope: Namespace.ID? = nil, @MapContentBuilder content: () -> C) where Content == MapContentView<SelectedValue, C> { self.init(content(), nil, .automatic, interactionModes, selection) }
    public init<SelectedValue: Hashable, C: MapContent>(initialPosition: MapCameraPosition, bounds: MapCameraBounds? = nil, interactionModes: MapInteractionModes = .all, selection: Binding<SelectedValue?>, scope: Namespace.ID? = nil, @MapContentBuilder content: () -> C) where Content == MapContentView<SelectedValue, C> { self.init(content(), nil, initialPosition, interactionModes, selection) }
    public init<SelectedValue: Hashable, C: MapContent>(position: Binding<MapCameraPosition>, bounds: MapCameraBounds? = nil, interactionModes: MapInteractionModes = .all, selection: Binding<SelectedValue?>, scope: Namespace.ID? = nil, @MapContentBuilder content: () -> C) where Content == MapContentView<SelectedValue, C> { self.init(content(), position, .automatic, interactionModes, selection) }
}

// MARK: - Around a map

public struct MapStyle: Sendable {
    public struct Elevation: Sendable { public static var automatic: Elevation { .init() }; public static var flat: Elevation { .init() }; public static var realistic: Elevation { .init() } }
    public struct StandardEmphasis: Sendable { public static var automatic: StandardEmphasis { .init() }; public static var muted: StandardEmphasis { .init() } }
    let isSatellite: Bool
    public static var standard: MapStyle { .init(isSatellite: false) }
    public static var imagery: MapStyle { .init(isSatellite: true) }
    public static var hybrid: MapStyle { .init(isSatellite: true) }
    public static func standard(elevation: Elevation = .automatic, emphasis: StandardEmphasis = .automatic, pointsOfInterest: PointOfInterestCategories = .all, showsTraffic: Bool = false) -> MapStyle { .standard }
    public static func imagery(elevation: Elevation = .automatic) -> MapStyle { .imagery }
    public static func hybrid(elevation: Elevation = .automatic, pointsOfInterest: PointOfInterestCategories = .all, showsTraffic: Bool = false) -> MapStyle { .hybrid }
}
public struct PointOfInterestCategories: ExpressibleByArrayLiteral, Sendable {
    public init(arrayLiteral: MKPointOfInterestCategory...) {}
    public static var all: PointOfInterestCategories { [] }
    public static var excludingAll: PointOfInterestCategories { [] }
    public static func including(_ categories: [MKPointOfInterestCategory]) -> PointOfInterestCategories { [] }
    public static func including(_ categories: MKPointOfInterestCategory...) -> PointOfInterestCategories { [] }
    public static func excluding(_ categories: [MKPointOfInterestCategory]) -> PointOfInterestCategories { [] }
    public static func excluding(_ categories: MKPointOfInterestCategory...) -> PointOfInterestCategories { [] }
}

/// A map's controls: the button that goes to the user is always there; the compass and the scale come as a map is
/// turned and zoomed, which it is not here.
public struct MapUserLocationButton: View {
    public init(scope: Namespace.ID? = nil) {}
    public var body: some View {
        Button {} label: { Image(systemName: "location").font(.system(size: 18)).frame(width: 44, height: 44).background(.regularMaterial, in: RoundedRectangle(cornerRadius: 8)) }
    }
}
public struct MapCompass: View { public init(scope: Namespace.ID? = nil) {}; public var body: some View { EmptyView() } }
public struct MapPitchToggle: View { public init(scope: Namespace.ID? = nil) {}; public var body: some View { EmptyView() } }
public struct MapScaleView: View { public init(anchorEdge: HorizontalEdge = .leading, scope: Namespace.ID? = nil) {}; public var body: some View { EmptyView() } }

private struct CameraWatch: ViewModifier {
    let isContinuous: Bool, action: (MapCameraUpdateContext) -> Void
    @State private var mine = MapWatchers()
    @Environment(\.mapWatchers) private var outer
    func body(content: Content) -> some View {
        let _ = mine.camera[ObjectIdentifier(mine)] = (isContinuous, action)
        content.environment(\.mapWatchers, outer + [mine])
    }
}
private struct MapControls<C: View>: ViewModifier {
    let controls: C
    @State private var box = MapControlsBox()
    func body(content: Content) -> some View {
        let _ = box.content = AnyView(controls)
        content.environment(\.mapControls, box)
    }
}
extension View {
    public func mapStyle(_ value: MapStyle) -> some View { environment(\.mapStyle, value) }
    public func onMapCameraChange(frequency: MapCameraUpdateFrequency = .onEnd, _ action: @escaping () -> Void) -> some View { modifier(CameraWatch(isContinuous: frequency.isContinuous) { _ in action() }) }
    public func onMapCameraChange(frequency: MapCameraUpdateFrequency = .onEnd, _ action: @escaping (MapCameraUpdateContext) -> Void) -> some View { modifier(CameraWatch(isContinuous: frequency.isContinuous, action: action)) }
    public func mapControls(@ViewBuilder _ content: () -> some View) -> some View { modifier(MapControls(controls: content())) }
    public func mapControlVisibility(_ visibility: Visibility) -> some View { self }
    public func mapScope(_ scope: Namespace.ID) -> some View { self }
    public func mapFeatureSelectionDisabled(_ selectionDisabled: @escaping (MapFeature) -> Bool) -> some View { self }
}

public struct MapReader<Content: View>: View {
    let content: (MapProxy) -> Content
    @State private var mine = MapWatchers()
    @Environment(\.mapWatchers) private var outer
    public init(@ViewBuilder content: @escaping (MapProxy) -> Content) { self.content = content }
    public var body: some View { content(MapProxy(watchers: mine)).environment(\.mapWatchers, outer + [mine]) }
}
/// Points are the map's own: another space than its is not told apart.
public struct MapProxy {
    let watchers: MapWatchers
    public func camera(framing region: MKCoordinateRegion) -> MapCamera { MapCamera(framing: Mercator.rect(region)) }
    public func camera(framing rect: MKMapRect) -> MapCamera { MapCamera(framing: rect) }
    public func convert(_ point: CGPoint, from space: some CoordinateSpaceProtocol) -> CLLocationCoordinate2D? { watchers.scale.map { Mercator.coordinate($0.place(point)) } }
    public func convert(_ coordinate: CLLocationCoordinate2D, to space: some CoordinateSpaceProtocol) -> CGPoint? { watchers.scale.map { $0(coordinate) } }
}

/// Street level imagery, of which there is none: the plain ground it has as it loads.
public struct LookAroundPreview: View {
    public init(scene: Binding<MKLookAroundScene?>, allowsNavigation: Bool = true, showsRoadLabels: Bool = true, pointsOfInterest: PointOfInterestCategories = .all, badgePosition: MKLookAroundBadgePosition = .topLeading) {}
    public init(initialScene: MKLookAroundScene?, allowsNavigation: Bool = true, showsRoadLabels: Bool = true, pointsOfInterest: PointOfInterestCategories = .all, badgePosition: MKLookAroundBadgePosition = .topLeading) {}
    public var body: some View { Color(uiColor: .secondarySystemBackground) }
}
