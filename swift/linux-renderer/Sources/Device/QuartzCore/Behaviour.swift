// QuartzCore's stub, beyond its empty values (docs/proposals/ios-apple-stubs.md, kind A):
//   a layer has its documented defaults, its sublayers and superlayer, and a frame that agrees with its
//   bounds, position, anchor point and transform;
//   3D transforms are multiplied, turned over and made affine;
//   what a layer draws is drawn with the view it is in (Drawing.swift). LAYERS DO NOT ANIMATE: an animation
//   added is not run, and what is shown is the value the layer was set to;
//   a display link calls its target sixty times a second, by a timer, while it is on a run loop and not paused;
//   a transaction's completion block runs when it is committed.
import AppleStubs
import AppleAdditions
import MotuCoreGraphics
import Foundation

/// An object kept without holding it.
final class Weak<Object: AnyObject> {
    private(set) weak var object: Object?
    init(_ object: Object?) { self.object = object }
}

/// "No animation", as an app writes it in a layer's actions.
extension NSNull: CAAction {}
/// The largest value: "for ever", of a repeat count.
#if !os(WASI) // Its C library has it.
public let HUGE: Float = .greatestFiniteMagnitude
#endif

enum Behaviour {
    nonisolated(unsafe) private static var transactions: [(() -> Void)?] = []

    private static func layers(_ layer: CALayer) -> [CALayer] { (layer._stubValues.stored("CALayer.sublayers") as? [CALayer]) ?? [] }
    private static func parent(_ layer: CALayer) -> CALayer? { (layer._stubValues.stored("CALayer.superlayer") as? Weak<CALayer>)?.object }
    private static func remove(_ layer: CALayer) {
        guard let parent = parent(layer) else { return }
        let rest: [CALayer]? = layers(parent).filter { $0 !== layer }
        parent._stubValues.set("CALayer.sublayers", rest)
        layer._stubValues.set("CALayer.superlayer", Weak<CALayer>(nil))
    }
    private static func insert(_ layer: CALayer, in parent: CALayer, at place: ([CALayer]) -> Int) {
        remove(layer)
        var all = layers(parent)
        all.insert(layer, at: min(max(0, place(all)), all.count))
        parent._stubValues.set("CALayer.sublayers", all as [CALayer]?)
        layer._stubValues.set("CALayer.superlayer", Weak(parent))
    }

    static func value(_ symbol: String, _ a: [Any]) -> Any? {
        let name = symbol.dropFirst("QuartzCore.".count)
        let layer = a.first as? CALayer
        func number(_ i: Int) -> CGFloat { Arguments.get(a, i, CGFloat.self) ?? 0 }
        switch name {
        case "CALayer.anchorPoint": return CGPoint(x: 0.5, y: 0.5)
        case "CALayer.opacity", "CALayer.speed", "CAAnimation.speed": return Float(1)
        case "CALayer.contentsScale", "CAShapeLayer.lineWidth", "CAShapeLayer.strokeEnd": return CGFloat(1)
        case "CAShapeLayer.miterLimit": return CGFloat(10)
        case "CAShapeLayer.fillColor": return CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1)
        case "CAShapeLayer.fillRule": return CAShapeLayerFillRule.nonZero
        case "CALayer.contentsRect": return CGRect(x: 0, y: 0, width: 1, height: 1)
        case "CAGradientLayer.startPoint": return CGPoint(x: 0.5, y: 0)
        case "CAGradientLayer.endPoint": return CGPoint(x: 0.5, y: 1)
        case "CATextLayer.fontSize": return CGFloat(36)
        case "CALayer.transform", "CALayer.sublayerTransform", "CATransform3DIdentity": return CATransform3D.motuIdentity
        case "CALayer.superlayer": return layer.flatMap(parent)
        case "CALayer.presentation()", "CALayer.model()": return layer
        case "CALayer.frame":
            guard let layer else { return nil }
            let size = layer.bounds.size, at = layer.anchorPoint
            return CGRect(x: -at.x * size.width, y: -at.y * size.height, width: size.width, height: size.height)
                .applying(layer.transform.motuAffine).offsetBy(dx: layer.position.x, dy: layer.position.y)
        case "CALayer.affineTransform()": return layer?.transform.motuAffine
        case "CALayer.convertTime(_:from:)", "CALayer.convertTime(_:to:)": return a[1]
        case "CALayer.needsDisplay(forKey:)": return false
        case "CATransform3DIsIdentity(_:)": return Arguments.get(a, 0, CATransform3D.self)?.motuRows == CATransform3D.motuIdentity.motuRows
        case "CATransform3DEqualToTransform(_:_:)": return Arguments.get(a, 0, CATransform3D.self)?.motuRows == Arguments.get(a, 1, CATransform3D.self)?.motuRows
        case "CATransform3DIsAffine(_:)":
            guard let t = Arguments.get(a, 0, CATransform3D.self) else { return nil }
            return t.motuRows == CATransform3D.motu(t.motuAffine).motuRows
        case "CATransform3DGetAffineTransform(_:)": return Arguments.get(a, 0, CATransform3D.self)?.motuAffine
        case "CATransform3DMakeAffineTransform(_:)": return Arguments.get(a, 0, CGAffineTransform.self).map(CATransform3D.motu)
        case "CATransform3DMakeTranslation(_:_:_:)": return CATransform3D.motu(translation: number(0), number(1), number(2))
        case "CATransform3DMakeScale(_:_:_:)": return CATransform3D.motu(scale: number(0), number(1), number(2))
        case "CATransform3DMakeRotation(_:_:_:_:)": return CATransform3D.motu(rotation: number(0), number(1), number(2), number(3))
        case "CATransform3DTranslate(_:_:_:_:)": return Arguments.get(a, 0, CATransform3D.self).map { CATransform3D.motu(translation: number(1), number(2), number(3)).motuThen($0) }
        case "CATransform3DScale(_:_:_:_:)": return Arguments.get(a, 0, CATransform3D.self).map { CATransform3D.motu(scale: number(1), number(2), number(3)).motuThen($0) }
        case "CATransform3DRotate(_:_:_:_:_:)": return Arguments.get(a, 0, CATransform3D.self).map { CATransform3D.motu(rotation: number(1), number(2), number(3), number(4)).motuThen($0) }
        case "CATransform3DConcat(_:_:)":
            guard let x = Arguments.get(a, 0, CATransform3D.self), let y = Arguments.get(a, 1, CATransform3D.self) else { return nil }
            return x.motuThen(y)
        // Of an affine one: any other is given back as it is, as one without an inverse is.
        case "CATransform3DInvert(_:)":
            guard let t = Arguments.get(a, 0, CATransform3D.self) else { return nil }
            let m = t.motuAffine
            return t.motuRows == CATransform3D.motu(m).motuRows && m.a * m.d != m.b * m.c ? CATransform3D.motu(m.inverted()) : t
        default: return nil
        }
    }

    static func call(_ symbol: String, _ a: [Any]) {
        let name = symbol.dropFirst("QuartzCore.".count)
        let layer = a.first as? CALayer, other = Arguments.get(a, 1, CALayer.self)
        switch name {
        case "CADisplayLink.init(target:selector:)":
            guard let link = a.first as? CADisplayLink, a.count > 2, let selector = a[2] as? Selector else { return }
            // The link keeps its target until it is invalidated, as documented.
            link._stubValues.set("CADisplayLink.call", { [target = a[1], unowned link] in _ = selector.motuCall(on: target, with: link) } as () -> Void)
        case "CADisplayLink.add(to:forMode:)":
            guard let link = a.first as? CADisplayLink, let loop = Arguments.get(a, 1, RunLoop.self), !(link._stubValues.stored("CADisplayLink.timer") is Timer) else { return }
            let frame = 1.0 / 60
            nonisolated(unsafe) let shown = link
            let timer = Timer(timeInterval: frame, repeats: true) { _ in
                guard !shown.isPaused else { return }
                let now = ProcessInfo.processInfo.systemUptime
                shown._stubValues.set("CADisplayLink.timestamp", now as CFTimeInterval)
                shown._stubValues.set("CADisplayLink.targetTimestamp", now + frame as CFTimeInterval)
                (shown._stubValues.stored("CADisplayLink.call") as? () -> Void)?()
            }
            link._stubValues.set("CADisplayLink.duration", frame as CFTimeInterval)
            link._stubValues.set("CADisplayLink.timer", timer)
            loop.add(timer, forMode: .default)
        case "CADisplayLink.invalidate()", "CADisplayLink.remove(from:forMode:)":
            guard let link = a.first as? CADisplayLink else { return }
            (link._stubValues.stored("CADisplayLink.timer") as? Timer)?.invalidate()
            link._stubValues.set("CADisplayLink.timer", 0)
            if name.hasSuffix("invalidate()") { link._stubValues.set("CADisplayLink.call", 0) }
        case "CALayer.addSublayer(_:)":
            if let layer, let other { insert(other, in: layer) { $0.count } }
        case "CALayer.insertSublayer(_:at:)":
            if let layer, let other, let i = Arguments.get(a, 2, UInt32.self) { insert(other, in: layer) { min(Int(i), $0.count) } }
        case "CALayer.insertSublayer(_:below:)", "CALayer.insertSublayer(_:above:)":
            let sibling = Arguments.get(a, 2, CALayer.self), above = name.contains("above")
            if let layer, let other { insert(other, in: layer) { all in all.firstIndex { $0 === sibling }.map { $0 + (above ? 1 : 0) } ?? (above ? all.count : 0) } }
        case "CALayer.replaceSublayer(_:with:)":
            if let layer, let other, let new = Arguments.get(a, 2, CALayer.self) { insert(new, in: layer) { all in all.firstIndex { $0 === other } ?? all.count }; remove(other) }
        case "CALayer.removeFromSuperlayer()": if let layer { remove(layer) }
        case "CALayer.sublayers=":
            if let layer { for child in layers(layer) { child._stubValues.set("CALayer.superlayer", Weak(layer)) } }
        case "CALayer.frame=":
            // Its bounds and position; the frame is worked out from them again.
            if let layer, let frame = Arguments.get(a, 1, CGRect.self) {
                let at = layer.anchorPoint
                layer._stubValues.set("CALayer.bounds", CGRect(origin: layer.bounds.origin, size: frame.size))
                layer._stubValues.set("CALayer.position", CGPoint(x: frame.minX + at.x * frame.width, y: frame.minY + at.y * frame.height))
                layer._stubValues.set("CALayer.frame", NSNull())
            }
        case "CALayer.setAffineTransform(_:)":
            if let layer, let t = Arguments.get(a, 1, CGAffineTransform.self) { layer._stubValues.set("CALayer.transform", CATransform3D.motu(t)) }
        case "CATransaction.begin()": transactions.append(nil)
        case "CATransaction.setCompletionBlock(_:)":
            let block = Arguments.get(a, 0, (() -> Void)?.self) ?? nil
            if transactions.isEmpty { block?() } else { transactions[transactions.count - 1] = block }
        case "CATransaction.commit()": (transactions.popLast() ?? nil)?()
        default: break
        }
    }
}

extension CATransform3D {
    static var motuIdentity: CATransform3D { motu(.identity) }
    static func motu(_ t: CGAffineTransform) -> CATransform3D { CATransform3D(m11: t.a, m12: t.b, m13: 0, m14: 0, m21: t.c, m22: t.d, m23: 0, m24: 0, m31: 0, m32: 0, m33: 1, m34: 0, m41: t.tx, m42: t.ty, m43: 0, m44: 1) }
    static func motu(translation x: CGFloat, _ y: CGFloat, _ z: CGFloat) -> CATransform3D { var t = motuIdentity; t.m41 = x; t.m42 = y; t.m43 = z; return t }
    static func motu(scale x: CGFloat, _ y: CGFloat, _ z: CGFloat) -> CATransform3D { var t = motuIdentity; t.m11 = x; t.m22 = y; t.m33 = z; return t }
    static func motu(rotation angle: CGFloat, _ x: CGFloat, _ y: CGFloat, _ z: CGFloat) -> CATransform3D {
        let l = (x * x + y * y + z * z).squareRoot()
        guard l > 0 else { return motuIdentity }
        let (x, y, z, c, s) = (x / l, y / l, z / l, cos(angle), sin(angle)), k = 1 - c
        return CATransform3D(m11: c + x * x * k, m12: x * y * k + z * s, m13: x * z * k - y * s, m14: 0, m21: x * y * k - z * s, m22: c + y * y * k, m23: y * z * k + x * s, m24: 0,
                             m31: x * z * k + y * s, m32: y * z * k - x * s, m33: c + z * z * k, m34: 0, m41: 0, m42: 0, m43: 0, m44: 1)
    }
    /// How it moves what lies flat: what is seen of it, without perspective.
    public var motuAffine: CGAffineTransform { CGAffineTransform(a: m11, b: m12, c: m21, d: m22, tx: m41, ty: m42) }
    var motuRows: [[CGFloat]] { [[m11, m12, m13, m14], [m21, m22, m23, m24], [m31, m32, m33, m34], [m41, m42, m43, m44]] }
    /// This one first, then the other.
    func motuThen(_ other: CATransform3D) -> CATransform3D {
        let (x, y) = (motuRows, other.motuRows)
        let p = (0 ..< 4).map { i in (0 ..< 4).map { j in (0 ..< 4).reduce(CGFloat(0)) { $0 + x[i][$1] * y[$1][j] } } }
        return CATransform3D(m11: p[0][0], m12: p[0][1], m13: p[0][2], m14: p[0][3], m21: p[1][0], m22: p[1][1], m23: p[1][2], m24: p[1][3],
                             m31: p[2][0], m32: p[2][1], m33: p[2][2], m34: p[2][3], m41: p[3][0], m42: p[3][1], m43: p[3][2], m44: p[3][3])
    }
}
