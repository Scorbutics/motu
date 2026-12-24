// The ground of a map, and an MKMapView over it. There are no map tiles on Linux: the ground is the sea and the land,
// from Natural Earth's outlines (Land.swift), too coarse for a city, where it is plain.
import CoreLocation
import Foundation
import SwiftUI
import UIKit

/// A part of the world in a view: map points to the view's.
struct MapScale {
    let size: CGSize
    /// Points of the view for one of the map.
    let k: Double
    let middle: MKMapPoint
    let center: CGPoint

    /// All of the frame's rectangle, in the view less the insets.
    init(_ frame: MapFrame, in size: CGSize) {
        let w = max(Double(size.width - frame.insets.left - frame.insets.right), 1), h = max(Double(size.height - frame.insets.top - frame.insets.bottom), 1)
        let r = frame.rect
        // The map there is before one is told where to be fills the width.
        k = min(w / max(r.size.width, 1), h / max(r.size.height, 1))
        middle = MKMapPoint(x: r.origin.x + r.size.width / 2, y: r.origin.y + r.size.height / 2)
        center = CGPoint(x: frame.insets.left + CGFloat(w) / 2, y: frame.insets.top + CGFloat(h) / 2)
        self.size = size
    }

    func callAsFunction(_ p: MKMapPoint) -> CGPoint { CGPoint(x: center.x + CGFloat((p.x - middle.x) * k), y: center.y + CGFloat((p.y - middle.y) * k)) }
    func callAsFunction(_ c: CLLocationCoordinate2D) -> CGPoint { self(Mercator.point(c)) }
    /// Whether the outlines are fine enough: about a tenth of a degree is a point.
    var showsLand: Bool { k * Mercator.world / 360 < 40 }
}

struct MapGround: View {
    let scale: MapScale
    var isSatellite = false
    @Environment(\.colorScheme) private var scheme

    private static let land: [[MKMapPoint]] = Land.rings.map { $0.map { Mercator.point(CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude)) } }

    var body: some View {
        let scale = scale, dark = scheme == .dark || isSatellite
        let sea = dark ? Color(red: 0.08, green: 0.16, blue: 0.30) : Color(red: 0.05, green: 0.65, blue: 0.97)
        let land = dark ? Color(red: 0.20, green: 0.27, blue: 0.20) : Color(red: 0.69, green: 0.89, blue: 0.51)
        let plain = dark ? Color(red: 0.17, green: 0.18, blue: 0.19) : Color(red: 0.96, green: 0.95, blue: 0.92)
        Canvas { context, size in
            let all = CGRect(origin: .zero, size: size)
            guard scale.showsLand else { return context.fill(Path(all), with: .color(plain)) }
            context.fill(Path(all), with: .color(sea))
            var path = Path()
            // The world, and what is seen of it past its edges.
            for turn in [-1.0, 0, 1] {
                for ring in Self.land {
                    let points = ring.map { scale(MKMapPoint(x: $0.x + turn * Mercator.world, y: $0.y)) }
                    guard points.contains(where: { $0.x > -200 && $0.x < size.width + 200 }) else { continue }
                    path.addLines(points)
                    path.closeSubpath()
                }
            }
            context.fill(path, with: .color(land), style: FillStyle(eoFill: true))
        }
        .accessibilityHidden(true)
    }
}

extension MKMapView: MotuDrawnView {
    public var motuDrawn: AnyView { AnyView(MapViewDrawn(map: self)) }
}

private struct MapViewDrawn: View {
    let map: MKMapView
    @State private var from: MKMapRect?

    var body: some View {
        GeometryReader { proxy in
            let scale = MapScale(map.motuFrame, in: proxy.size)
            let _ = from
            ZStack(alignment: .topLeading) {
                MapGround(scale: scale, isSatellite: map.mapType != .standard && map.mapType != .mutedStandard)
                lines(scale)
                ForEach(Array(marks(scale).enumerated()), id: \.offset) { _, mark in mark.view.position(mark.place) }
            }
            .contentShape(Rectangle())
            .gesture(drag(scale), including: map.isScrollEnabled ? .all : .subviews)
        }
        .clipped()
    }

    /// A finger moves the map.
    private func drag(_ scale: MapScale) -> some Gesture {
        DragGesture(minimumDistance: 10)
            .onChanged { value in
                let start = from ?? map.motuFrame.rect
                if from == nil { from = start }
                map.motuFrame.rect.origin = MKMapPoint(x: start.origin.x - Double(value.translation.width) / scale.k, y: start.origin.y - Double(value.translation.height) / scale.k)
                from = start
            }
            .onEnded { _ in
                from = nil
                map.delegate?.mapView(map, regionDidChangeAnimated: false)
            }
    }

    private func lines(_ scale: MapScale) -> some View {
        let lines = map.overlays.compactMap { overlay -> (Path, Color, CGFloat)? in
            guard let line = overlay as? MKPolyline, let renderer = map.renderer(for: line) as? MKPolylineRenderer else { return nil }
            var path = Path()
            path.addLines(line.motuPoints.map { scale($0) })
            return (path, renderer.strokeColor.map { Color(uiColor: $0) } ?? .blue, renderer.lineWidth > 0 ? renderer.lineWidth : 1)
        }
        return Canvas { context, _ in
            for (path, color, width) in lines { context.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round)) }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private struct Mark { var place: CGPoint; var view: AnyView }

    /// The annotations seen, each unless another is already there, as MapKit leaves those that meet out.
    private func marks(_ scale: MapScale) -> [Mark] {
        var taken: [CGRect] = [], marks: [Mark] = []
        for annotation in map.annotations {
            let place = scale(annotation.coordinate)
            guard place.x > -20, place.y > -20, place.x < scale.size.width + 20, place.y < scale.size.height + 20 else { continue }
            let box = CGRect(x: place.x - 14, y: place.y - 28, width: 28, height: 28)
            guard !taken.contains(where: { $0.intersects(box) }) else { continue }
            taken.append(box)
            if let view = map.delegate?.mapView(map, viewFor: annotation) {
                // An image drawn by the app has no pixels here: a dot is where it would be.
                let image = view.image.flatMap { $0.motuIsDrawable ? AnyView(Image(uiImage: $0)) : nil }
                marks.append(Mark(place: place, view: image ?? AnyView(Circle().fill(.red).overlay(Circle().strokeBorder(.white, lineWidth: 2)).frame(width: 20, height: 20))))
            } else {
                marks.append(Mark(place: CGPoint(x: place.x, y: place.y - 14), view: AnyView(MapBalloon(title: annotation.title ?? nil))))
            }
        }
        return marks
    }
}

/// The marker MapKit draws for an annotation its app has no view for.
struct MapBalloon: View {
    var title: String?
    var tint: Color = .red

    var body: some View {
        Circle().fill(tint).overlay(Image(systemName: "mappin").font(.system(size: 14, weight: .semibold)).foregroundStyle(.white))
            .frame(width: 28, height: 28)
            .overlay(alignment: .top) {
                if let title { Text(title).font(.system(size: 11, weight: .semibold)).lineLimit(1).fixedSize().offset(y: 30) }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(title ?? "")
    }
}
