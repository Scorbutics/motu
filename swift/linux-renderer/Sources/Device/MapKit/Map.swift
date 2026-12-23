// SwiftUI's Map, by hand: there are no map tiles on Linux, so it is the plain ground a map shows before they
// load, with the app's own annotations over it where the region puts them.
import CoreLocation
import SwiftUI

public struct Map<Content>: View where Content: View {
    let region: MKCoordinateRegion?, annotations: [(CLLocationCoordinate2D, AnyView)]
    public var body: some View {
        GeometryReader { proxy in
            Color(red: 0.96, green: 0.95, blue: 0.92)
            if let region {
                ForEach(annotations.indices, id: \.self) { i in
                    annotations[i].1.position(
                        x: proxy.size.width * (0.5 + (annotations[i].0.longitude - region.center.longitude) / max(region.span.longitudeDelta, .leastNormalMagnitude)),
                        y: proxy.size.height * (0.5 - (annotations[i].0.latitude - region.center.latitude) / max(region.span.latitudeDelta, .leastNormalMagnitude)))
                }
            }
        }.clipped()
    }
}
public typealias _DefaultMapContent = EmptyView
extension Map where Content == _DefaultMapContent {
    public init(coordinateRegion: Binding<MKCoordinateRegion>, interactionModes: MapInteractionModes = .all, showsUserLocation: Bool = false, userTrackingMode: Binding<MapUserTrackingMode>? = nil) { region = coordinateRegion.wrappedValue; annotations = [] }
}
extension Map {
    public init<Items: RandomAccessCollection, A: MapAnnotationProtocol>(coordinateRegion: Binding<MKCoordinateRegion>, interactionModes: MapInteractionModes = .all, showsUserLocation: Bool = false, userTrackingMode: Binding<MapUserTrackingMode>? = nil, annotationItems: Items, annotationContent: @escaping (Items.Element) -> A) where Content == _DefaultMapContent, Items.Element: Identifiable {
        region = coordinateRegion.wrappedValue
        annotations = annotationItems.compactMap { (annotationContent($0) as? any _PlacedAnnotation).map { ($0._place, $0._view) } }
    }
}
/// An annotation that says where it is.
protocol _PlacedAnnotation { var _place: CLLocationCoordinate2D { get }; var _view: AnyView { get } }
public struct MapMarker: MapAnnotationProtocol, _PlacedAnnotation {
    let _place: CLLocationCoordinate2D, tint: Color?
    var _view: AnyView { AnyView(Circle().fill(tint ?? .red).frame(width: 28, height: 28)) }
    public init(coordinate: CLLocationCoordinate2D, tint: Color? = nil) { _place = coordinate; self.tint = tint }
}
public struct MapPin: MapAnnotationProtocol, _PlacedAnnotation {
    let _place: CLLocationCoordinate2D, tint: Color?
    var _view: AnyView { AnyView(Circle().fill(tint ?? .red).frame(width: 14, height: 14)) }
    public init(coordinate: CLLocationCoordinate2D, tint: Color? = nil) { _place = coordinate; self.tint = tint }
}
public struct MapAnnotation<Content: View>: MapAnnotationProtocol, _PlacedAnnotation {
    let _place: CLLocationCoordinate2D, content: Content
    var _view: AnyView { AnyView(content) }
    public init(coordinate: CLLocationCoordinate2D, anchorPoint: CGPoint = CGPoint(x: 0.5, y: 0.5), @ViewBuilder content: () -> Content) { _place = coordinate; self.content = content() }
}
