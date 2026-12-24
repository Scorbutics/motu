// MapKit's stub, beyond its empty values: where things are on a map, and what an MKMapView holds. MapView.swift draws it.
//   A map point is a place on the world's square, as MapKit documents it: Mercator's projection, 268435456 wide;
//   a map keeps its region, its annotations and its overlays, and asks its delegate how those are drawn;
//   NOT HERE: tiles, streets and names; a search, directions, a snapshot; the user's location, which nobody knows.
import AppleStubs
import CoreLocation
import Foundation
import UIKit

/// Places as map points.
enum Mercator {
    static let world = 268_435_456.0
    static func point(_ c: CLLocationCoordinate2D) -> MKMapPoint {
        let s = min(max(sin(c.latitude * .pi / 180), -0.9999), 0.9999)
        return MKMapPoint(x: (c.longitude + 180) / 360 * world, y: (0.5 - log((1 + s) / (1 - s)) / (4 * .pi)) * world)
    }
    static func coordinate(_ p: MKMapPoint) -> CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: atan(sinh(.pi * (1 - 2 * p.y / world))) * 180 / .pi, longitude: p.x / world * 360 - 180)
    }
    /// The Earth's circumference, over the world's width at a latitude.
    static func pointsPerMeter(_ latitude: Double) -> Double { world / (40_075_016.686 * max(cos(latitude * .pi / 180), 0.0001)) }

    static func rect(_ r: MKCoordinateRegion) -> MKMapRect {
        let a = point(CLLocationCoordinate2D(latitude: min(r.center.latitude + r.span.latitudeDelta / 2, 85), longitude: r.center.longitude - r.span.longitudeDelta / 2))
        let b = point(CLLocationCoordinate2D(latitude: max(r.center.latitude - r.span.latitudeDelta / 2, -85), longitude: r.center.longitude + r.span.longitudeDelta / 2))
        // The region's middle is the map's, though a degree is longer on the map further from the equator.
        let c = point(r.center), size = MKMapSize(width: b.x - a.x, height: b.y - a.y)
        return MKMapRect(origin: MKMapPoint(x: c.x - size.width / 2, y: c.y - size.height / 2), size: size)
    }
    static func region(_ r: MKMapRect) -> MKCoordinateRegion {
        let a = coordinate(r.origin), b = coordinate(MKMapPoint(x: r.origin.x + r.size.width, y: r.origin.y + r.size.height))
        return MKCoordinateRegion(
            center: coordinate(MKMapPoint(x: r.origin.x + r.size.width / 2, y: r.origin.y + r.size.height / 2)),
            span: MKCoordinateSpan(latitudeDelta: a.latitude - b.latitude, longitudeDelta: b.longitude - a.longitude))
    }
}

/// What a map was asked to show: a part of the world, in its bounds less some room.
struct MapFrame {
    var rect: MKMapRect
    var insets: UIEdgeInsets = .zero
    /// Where a map is before it is told, for the United States: the middle GoCycling's recording has (run 51479540004), 61.5 degrees
    /// over an iPhone's 402 points.
    static var initial: MapFrame {
        MapFrame(rect: Mercator.rect(MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: 37.13, longitude: -95.79), span: MKCoordinateSpan(latitudeDelta: 40, longitudeDelta: 61.5))))
    }
}

extension MKMapView {
    var motuFrame: MapFrame {
        get { (_stubValues.stored("MKMapView.frame") as? MapFrame) ?? .initial }
        set { _stubValues.set("MKMapView.frame", newValue) }
    }
}

enum Behaviour {
    private static func object<T>(_ a: [Any], _ i: Int = 0, _ type: T.Type = T.self) -> T? { Arguments.get(a, i, type) }

    static func call(_ symbol: String, _ a: [Any]) {
        let name = symbol.dropFirst("MapKit.".count)
        // The coordinates a line is made of.
        if name == "MKPolyline.init(coordinates:count:)" || name == "MKPolyline.init(points:count:)", let line: MKPolyline = object(a), let count: Int = object(a, 2) {
            let points: [MKMapPoint]? = object(a, 1, UnsafePointer<CLLocationCoordinate2D>.self).map { p in (0 ..< count).map { Mercator.point(p[$0]) } }
                ?? object(a, 1, UnsafePointer<MKMapPoint>.self).map { p in (0 ..< count).map { p[$0] } }
            line._stubValues.set("MKMultiPoint.points", points ?? [])
            line._stubValues.set("MKMultiPoint.pointCount", points?.count ?? 0)
        } else if name == "MKPolylineRenderer.init(overlay:)" || name == "MKOverlayRenderer.init(overlay:)" || name == "MKPolylineRenderer.init(polyline:)", let renderer: MKOverlayRenderer = object(a) {
            if let line = object(a, 1, MKPolyline.self) { renderer._stubValues.set("MKPolylineRenderer.polyline", line) }
        }
        guard let map: MKMapView = object(a) else { return }
        MainActor.assumeIsolated {
            func keep(_ list: [any MKAnnotation]) { map._stubValues.set("MKMapView.annotations", list) }
            func lay(_ list: [any MKOverlay]) { map._stubValues.set("MKMapView.overlays", list) }
            switch name {
            case "MKMapView.region=": if let r: MKCoordinateRegion = object(a, 1) { map.motuFrame = MapFrame(rect: Mercator.rect(r)) }
            case "MKMapView.setVisibleMapRect(_:animated:)": if let r: MKMapRect = object(a, 1) { map.motuFrame = MapFrame(rect: r) }
            case "MKMapView.setVisibleMapRect(_:edgePadding:animated:)": if let r: MKMapRect = object(a, 1) { map.motuFrame = MapFrame(rect: r, insets: object(a, 2) ?? .zero) }
            case "MKMapView.addAnnotations(_:)": keep(map.annotations + (object(a, 1) ?? []))
            case "MKMapView.removeAnnotation(_:)": if let gone: any MKAnnotation = object(a, 1) { keep(map.annotations.filter { $0 !== gone }) }
            case "MKMapView.removeAnnotations(_:)":
                let gone = Set((object(a, 1, [any MKAnnotation].self) ?? []).map { ObjectIdentifier($0) })
                keep(map.annotations.filter { !gone.contains(ObjectIdentifier($0)) })
            case "MKMapView.showAnnotations(_:animated:)":
                let shown = object(a, 1, [any MKAnnotation].self) ?? [], points = shown.map { Mercator.point($0.coordinate) }
                let added = Set(map.annotations.map { ObjectIdentifier($0) })
                keep(map.annotations + shown.filter { !added.contains(ObjectIdentifier($0)) })
                if let x = points.map(\.x).min(), let y = points.map(\.y).min(), let right = points.map(\.x).max(), let bottom = points.map(\.y).max() {
                    // One place is shown with a neighbourhood around it.
                    let least = Mercator.world / 40_000
                    let size = MKMapSize(width: max(right - x, least), height: max(bottom - y, least))
                    map.motuFrame = MapFrame(rect: MKMapRect(origin: MKMapPoint(x: (x + right - size.width) / 2, y: (y + bottom - size.height) / 2), size: size), insets: UIEdgeInsets(top: 40, left: 40, bottom: 40, right: 40))
                }
            case "MKMapView.addOverlay(_:)", "MKMapView.addOverlay(_:level:)": if let new: any MKOverlay = object(a, 1) { lay(map.overlays + [new]) }
            case "MKMapView.removeOverlay(_:)": if let gone: any MKOverlay = object(a, 1) { lay(map.overlays.filter { $0 !== gone }) }
            case "MKMapView.removeOverlays(_:)":
                let gone = Set((object(a, 1, [any MKOverlay].self) ?? []).map { ObjectIdentifier($0) })
                lay(map.overlays.filter { !gone.contains(ObjectIdentifier($0)) })
            case "MKMapView.setUserTrackingMode(_:animated:)": if let mode: MKUserTrackingMode = object(a, 1) { map.userTrackingMode = mode }
            default: break
            }
        }
    }

    static func value(_ symbol: String, _ a: [Any]) -> Any? {
        let name = symbol.dropFirst("MapKit.".count)
        switch name {
        case "MKMapPoint.init(_:)": return object(a, 0, CLLocationCoordinate2D.self).map(Mercator.point)
        case "MKMapPoint.coordinate": return object(a, 0, MKMapPoint.self).map(Mercator.coordinate)
        case "MKMapPoint.distance(to:)":
            guard let p: MKMapPoint = object(a), let q: MKMapPoint = object(a, 1) else { return nil }
            return hypot(p.x - q.x, p.y - q.y) / Mercator.pointsPerMeter((p.coordinate.latitude + q.coordinate.latitude) / 2)
        case "MKMapPointsPerMeterAtLatitude(_:)": return object(a, 0, Double.self).map(Mercator.pointsPerMeter)
        case "MKMapSize.world": return MKMapSize(width: Mercator.world, height: Mercator.world)
        case "MKMapRect.world": return MKMapRect(origin: MKMapPoint(x: 0, y: 0), size: MKMapSize(width: Mercator.world, height: Mercator.world))
        case "MKMapRect.null": return MKMapRect(origin: MKMapPoint(x: .infinity, y: .infinity), size: MKMapSize(width: 0, height: 0))
        case "MKMapRect.init(x:y:width:height:)":
            guard let x: Double = object(a), let y: Double = object(a, 1), let w: Double = object(a, 2), let h: Double = object(a, 3) else { return nil }
            return MKMapRect(origin: MKMapPoint(x: x, y: y), size: MKMapSize(width: w, height: h))
        case "MKCoordinateRegion.init(_:)": return object(a, 0, MKMapRect.self).map(Mercator.region)
        case "MKMultiPoint.points()":
            // The caller reads it while the line lives: kept with the line.
            guard let line: MKMultiPoint = object(a) else { return nil }
            if let made = line._stubValues.stored("MKMultiPoint.buffer") as? UnsafeMutablePointer<MKMapPoint> { return made }
            let points = line.motuPoints, buffer = UnsafeMutablePointer<MKMapPoint>.allocate(capacity: max(points.count, 1))
            buffer.initialize(from: points, count: points.count)
            line._stubValues.set("MKMultiPoint.buffer", buffer)
            return buffer
        case let key where key.hasPrefix("MKMapRect."): return rect(key, a)
        case "MKPolyline.boundingMapRect", "MKOverlay.boundingMapRect": return object(a, 0, MKMultiPoint.self).map { bounds($0.motuPoints) }
        case "MKMapView.region":
            return object(a, 0, MKMapView.self).map { map in MainActor.assumeIsolated { Mercator.region(map.motuFrame.rect) } }
        case "MKMapView.isScrollEnabled", "MKMapView.isZoomEnabled", "MKAnnotationView.isEnabled": return true
        case "MKOverlayRenderer.alpha": return CGFloat(1)
        case "MKMapView.renderer(for:)":
            guard let map: MKMapView = object(a), let overlay: any MKOverlay = object(a, 1) else { return nil }
            return MainActor.assumeIsolated { () -> MKOverlayRenderer? in
                // Asked for once: the app changes the one it has.
                let key = "MKMapView.renderer.\(UInt(bitPattern: ObjectIdentifier(overlay).hashValue))"
                if let made = map._stubValues.stored(key) as? MKOverlayRenderer { return made }
                guard let made = map.delegate?.mapView(map, rendererFor: overlay) else { return nil }
                map._stubValues.set(key, made)
                return made
            }
        default: return nil
        }
    }

    static func bounds(_ points: [MKMapPoint]) -> MKMapRect {
        guard let x = points.map(\.x).min(), let y = points.map(\.y).min(), let right = points.map(\.x).max(), let bottom = points.map(\.y).max() else { return .null }
        return MKMapRect(origin: MKMapPoint(x: x, y: y), size: MKMapSize(width: right - x, height: bottom - y))
    }

    private static func rect(_ name: Substring, _ a: [Any]) -> Any? {
        guard let r: MKMapRect = object(a) else { return nil }
        let cg = CGRect(x: r.origin.x, y: r.origin.y, width: r.size.width, height: r.size.height)
        func back(_ c: CGRect) -> MKMapRect { c.isNull ? .null : MKMapRect(origin: MKMapPoint(x: c.minX, y: c.minY), size: MKMapSize(width: c.width, height: c.height)) }
        let other = object(a, 1, MKMapRect.self).map { CGRect(x: $0.origin.x, y: $0.origin.y, width: $0.size.width, height: $0.size.height) }
        let isNull = r.origin.x.isInfinite || r.origin.y.isInfinite
        switch name.dropFirst("MKMapRect.".count) {
        case "minX": return Double(cg.minX)
        case "minY": return Double(cg.minY)
        case "midX": return Double(cg.midX)
        case "midY": return Double(cg.midY)
        case "maxX": return Double(cg.maxX)
        case "maxY": return Double(cg.maxY)
        case "width": return r.size.width
        case "height": return r.size.height
        case "isNull": return isNull
        case "isEmpty": return isNull || r.size.width == 0 || r.size.height == 0
        case "union(_:)": return isNull ? object(a, 1, MKMapRect.self) : other.map { $0.minX.isInfinite ? r : back(cg.union($0)) }
        case "intersection(_:)": return other.map { isNull || $0.minX.isInfinite ? .null : back(cg.intersection($0)) }
        case "insetBy(dx:dy:)", "offsetBy(dx:dy:)":
            guard let x: Double = object(a, 1), let y: Double = object(a, 2) else { return nil }
            return back(name.contains("inset") ? cg.insetBy(dx: x, dy: y) : cg.offsetBy(dx: x, dy: y))
        case "contains(_:)": return other.map(cg.contains) ?? object(a, 1, MKMapPoint.self).map { cg.contains(CGPoint(x: $0.x, y: $0.y)) }
        case "intersects(_:)": return other.map(cg.intersects)
        default: return nil
        }
    }
}

extension MKMultiPoint {
    var motuPoints: [MKMapPoint] { (_stubValues.stored("MKMultiPoint.points") as? [MKMapPoint]) ?? [] }
}

// Declared for iOS, which the generated file leaves out.
extension MKMapView {
    public func setRegion(_ region: MKCoordinateRegion, animated: Bool) { self.region = region }
    public var centerCoordinate: CLLocationCoordinate2D {
        get { region.center }
        set { setCenter(newValue, animated: false) }
    }
    public func setCenter(_ coordinate: CLLocationCoordinate2D, animated: Bool) {
        let p = Mercator.point(coordinate), size = motuFrame.rect.size
        motuFrame = MapFrame(rect: MKMapRect(origin: MKMapPoint(x: p.x - size.width / 2, y: p.y - size.height / 2), size: size))
    }
    public var visibleMapRect: MKMapRect {
        get { motuFrame.rect }
        set { motuFrame = MapFrame(rect: newValue) }
    }
    public func addAnnotation(_ annotation: any MKAnnotation) { addAnnotations([annotation]) }
    public func addOverlays(_ overlays: [any MKOverlay]) { overlays.forEach { addOverlay($0) } }
}
