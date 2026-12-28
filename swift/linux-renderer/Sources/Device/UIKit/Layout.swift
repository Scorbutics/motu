// UIKit's layout, beyond its empty values: a view's subviews where its constraints put them. NOT A SOLVER:
// each equation is used as soon as one side of it is known, until none says anything new; then a size
// nothing says is the view's own (its intrinsic size), and inequalities are taken as equal. Priorities are
// not weighed. Leading is left.
import AppleStubs
import AppleAdditions
import Foundation

/// One side of a view, in a constraint.
private struct Side { let view: Weak<UIView>, attribute: NSLayoutConstraint.Attribute, inset: CGFloat }
private struct Rule { let first: Side, second: Side?, relation: NSLayoutConstraint.Relation, multiplier: CGFloat }

public enum UIKitLayout {
    private static let anchors: [Substring: NSLayoutConstraint.Attribute] = ["leadingAnchor": .left, "leftAnchor": .left, "trailingAnchor": .right, "rightAnchor": .right, "topAnchor": .top,
        "bottomAnchor": .bottom, "widthAnchor": .width, "heightAnchor": .height, "centerXAnchor": .centerX, "centerYAnchor": .centerY]

    @MainActor private static func rule(_ first: NSObject?, _ second: NSObject?, _ relation: NSLayoutConstraint.Relation, multiplier: CGFloat = 1, constant: CGFloat = 0) -> NSLayoutConstraint? {
        func side(_ anchor: NSObject?) -> Side? { anchor.flatMap { (values($0))?.stored("side") as? Side } }
        guard let one = side(first) else { return nil }
        let made = NSLayoutConstraint()
        made._stubValues.set("rule", Rule(first: one, second: side(second), relation: relation, multiplier: multiplier))
        made._stubValues.set("NSLayoutConstraint.constant", constant)
        return made
    }
    @MainActor private static func values(_ anchor: NSObject) -> StubValues? {
        (anchor as? NSLayoutXAxisAnchor)?._stubValues ?? (anchor as? NSLayoutYAxisAnchor)?._stubValues ?? (anchor as? NSLayoutDimension)?._stubValues
    }

    static func value(_ name: Substring, _ a: [Any]) -> Any? {
        MainActor.assumeIsolated {
            let parts = name.split(separator: ".", maxSplits: 1)
            guard parts.count == 2 else { return nil }
            if let attribute = anchors[parts[1]], parts[0] == "UIView" || parts[0] == "UILayoutGuide" {
                let guide = a.first as? UILayoutGuide
                guard let view = (a.first as? UIView) ?? (guide?._stubValues.stored("owner") as? Weak<UIView>)?.object else { return nil }
                let anchor: NSObject = [.width, .height].contains(attribute) ? NSLayoutDimension() : [.left, .right, .centerX].contains(attribute) ? NSLayoutXAxisAnchor() : NSLayoutYAxisAnchor()
                values(anchor)?.set("side", Side(view: Weak(view), attribute: attribute, inset: (guide?._stubValues.stored("inset") as? CGFloat) ?? 0))
                return anchor
            }
            switch name {
            case "UIView.safeAreaLayoutGuide", "UIView.layoutMarginsGuide", "UIView.readableContentGuide":
                guard let view = a.first as? UIView else { return nil }
                let guide = UILayoutGuide()
                guide._stubValues.set("owner", Weak(view)); guide._stubValues.set("inset", name.hasSuffix("safeAreaLayoutGuide") ? CGFloat(0) : 8)
                return guide
            case "NSLayoutConstraint.priority": return UILayoutPriority(1000)
            case "NSLayoutConstraint.multiplier": return CGFloat(1)
            default: break
            }
            guard parts[0] == "NSLayoutAnchor" || parts[0] == "NSLayoutDimension", parts[1].hasPrefix("constraint(") else { return nil }
            let relation: NSLayoutConstraint.Relation = parts[1].contains("greaterThan") ? .greaterThanOrEqual : parts[1].contains("lessThan") ? .lessThanOrEqual : .equal
            let first = a.first as? NSObject
            if parts[1].contains("ToConstant:") { return rule(first, nil, relation, constant: Arguments.get(a, 1) ?? 0) }
            let scaled = parts[1].contains("multiplier:")
            return rule(first, a[1] as? NSObject, relation, multiplier: scaled ? Arguments.get(a, 2) ?? 1 : 1,
                        constant: parts[1].contains("constant:") ? Arguments.get(a, scaled ? 3 : 2) ?? 0 : 0)
        }
    }

    @MainActor private static func activate(_ list: [NSLayoutConstraint], _ on: Bool) {
        for constraint in list {
            constraint._stubValues.set("NSLayoutConstraint.isActive", on)
            guard let rule = constraint._stubValues.stored("rule") as? Rule else { continue }
            for view in [rule.first.view.object, rule.second?.view.object] {
                guard let view else { continue }
                let others = ((view._stubValues.stored("layoutRules") as? [NSLayoutConstraint]) ?? []).filter { $0 !== constraint }
                view._stubValues.set("layoutRules", on ? others + [constraint] : others)
            }
        }
    }

    static func call(_ name: Substring, _ a: [Any]) {
        guard name.hasPrefix("NSLayoutConstraint.") || name.contains("onstraint") || name == "UIView.layoutIfNeeded()" else { return }
        MainActor.assumeIsolated {
            switch name {
            case "NSLayoutConstraint.activate(_:)", "NSLayoutConstraint.deactivate(_:)": activate(Arguments.get(a, 0) ?? [], name.contains(".activate"))
            case "NSLayoutConstraint.isActive=": if let c = a.first as? NSLayoutConstraint { activate([c], c.isActive) }
            case "UIView.addConstraint(_:)", "UIView.removeConstraint(_:)": if let c = Arguments.get(a, 1, NSLayoutConstraint.self) { activate([c], name.contains("add")) }
            case "UIView.addConstraints(_:)", "UIView.removeConstraints(_:)": activate(Arguments.get(a, 1) ?? [], name.contains("add"))
            case "NSLayoutConstraint.init(item:attribute:relatedBy:toItem:attribute:multiplier:constant:)":
                func side(_ item: Int, _ attribute: Int) -> Side? {
                    let view = Arguments.get(a, item, UIView.self) ?? Arguments.get(a, item, UIView?.self) ?? nil
                    let named = Arguments.get(a, attribute, NSLayoutConstraint.Attribute.self) ?? .notAnAttribute
                    return view.map { Side(view: Weak($0), attribute: named == .leading ? .left : named == .trailing ? .right : named, inset: 0) }
                }
                guard let made = a.first as? NSLayoutConstraint, let first = side(1, 2) else { return }
                made._stubValues.set("rule", Rule(first: first, second: side(4, 5), relation: Arguments.get(a, 3) ?? .equal, multiplier: Arguments.get(a, 6) ?? 1))
                made._stubValues.set("NSLayoutConstraint.constant", Arguments.get(a, 7, CGFloat.self) ?? 0)
            case "UIView.layoutIfNeeded()": if let view = a.first as? UIView, view.bounds.width > 0 { layOut(view) }
            default: break
            }
        }
    }

    /// One axis of a view: where it starts and ends, of what is known.
    private struct Span {
        var low: CGFloat?, high: CGFloat?, size: CGFloat?, middle: CGFloat?
        mutating func complete() {
            if size == nil { if let low, let high { size = high - low } else if let low, let middle { size = 2 * (middle - low) } else if let high, let middle { size = 2 * (high - middle) } }
            guard let size else { return }
            if low == nil { low = high.map { $0 - size } ?? middle.map { $0 - size / 2 } }
            if let low { high = low + size; middle = low + size / 2 }
        }
    }

    /// Places a view's subviews, and theirs, then says layoutSubviews().
    @MainActor public static func layOut(_ view: UIView) {
        place(in: view)
        view.layoutSubviews()
        for child in view.subviews where child.bounds.width > 0 { layOut(child) }
    }

    @MainActor private static func place(in view: UIView) {
        let children = view.subviews
        var rules: [NSLayoutConstraint] = []
        for v in [view] + children { for c in (v._stubValues.stored("layoutRules") as? [NSLayoutConstraint]) ?? [] where !rules.contains(where: { $0 === c }) { rules.append(c) } }
        guard !rules.isEmpty else { return }
        var spans: [ObjectIdentifier: (x: Span, y: Span)] = [:]
        let box = view.bounds
        spans[ObjectIdentifier(view)] = (Span(low: box.minX, high: box.maxX, size: box.width, middle: box.midX), Span(low: box.minY, high: box.maxY, size: box.height, middle: box.midY))
        for child in children { spans[ObjectIdentifier(child)] = (Span(), Span()) }
        let ruled = Set(rules.flatMap { c -> [ObjectIdentifier] in (c._stubValues.stored("rule") as? Rule).map { [$0.first.view.object, $0.second?.view.object].compactMap { $0.map { ObjectIdentifier($0) } } } ?? [] })

        func get(_ s: Side) -> CGFloat?? {
            guard let v = s.view.object, let span = spans[ObjectIdentifier(v)] else { return nil }
            let value: CGFloat? = switch s.attribute {
            case .left: span.x.low.map { $0 + s.inset }
            case .right: span.x.high.map { $0 - s.inset }
            case .top: span.y.low.map { $0 + s.inset }
            case .bottom: span.y.high.map { $0 - s.inset }
            case .width: span.x.size.map { $0 - 2 * s.inset }
            case .height: span.y.size.map { $0 - 2 * s.inset }
            case .centerX: span.x.middle
            case .centerY: span.y.middle
            default: nil
            }
            return .some(value)
        }
        func set(_ s: Side, _ value: CGFloat) {
            guard let v = s.view.object, var span = spans[ObjectIdentifier(v)] else { return }
            switch s.attribute {
            case .left: span.x.low = value - s.inset
            case .right: span.x.high = value + s.inset
            case .top: span.y.low = value - s.inset
            case .bottom: span.y.high = value + s.inset
            case .width: span.x.size = value + 2 * s.inset
            case .height: span.y.size = value + 2 * s.inset
            case .centerX: span.x.middle = value
            case .centerY: span.y.middle = value
            default: return
            }
            span.x.complete(); span.y.complete()
            spans[ObjectIdentifier(v)] = span
        }
        /// Uses each rule one of whose sides is known; whether any said something new.
        func pass(inequalities: Bool) -> Bool {
            for c in rules {
                guard let rule = c._stubValues.stored("rule") as? Rule, (rule.relation == .equal) != inequalities, let known = get(rule.first) else { continue }
                if let second = rule.second {
                    guard let other = get(second) else { continue }
                    if known == nil, let other { set(rule.first, other * rule.multiplier + c.constant); return true }
                    if let known, other == nil, rule.multiplier != 0 { set(second, (known - c.constant) / rule.multiplier); return true }
                } else if known == nil { set(rule.first, c.constant); return true }
            }
            return false
        }
        func ownSize() -> Bool {
            for child in children where ruled.contains(ObjectIdentifier(child)) {
                let id = ObjectIdentifier(child)
                guard let span = spans[id], span.x.size == nil || span.y.size == nil else { continue }
                var own = child.intrinsicContentSize
                if own.width <= 0, own.height <= 0 { own = child.sizeThatFits(box.size) }
                if span.x.size == nil, own.width > 0 { spans[id]!.x.size = own.width; spans[id]!.x.complete(); return true }
                if span.y.size == nil, own.height > 0 { spans[id]!.y.size = own.height; spans[id]!.y.complete(); return true }
            }
            return false
        }
        for _ in 0 ..< rules.count * 4 + children.count * 4 { guard pass(inequalities: false) || ownSize() || pass(inequalities: true) else { break } }
        for child in children where ruled.contains(ObjectIdentifier(child)) {
            guard let (x, y) = spans[ObjectIdentifier(child)] else { continue }
            let old = child.frame
            child.frame = CGRect(x: x.low ?? old.minX, y: y.low ?? old.minY, width: max(0, x.size ?? old.width), height: max(0, y.size ?? old.height))
        }
    }
}

/// The screen's coordinates, which the app's one window has too.
@MainActor private final class ScreenSpace: UICoordinateSpace {
    static let shared = ScreenSpace()
    var bounds: CGRect { CGRect(origin: .zero, size: DeviceScreen.size) }
}

// (Left as written: optimizing `space as? UIView` here crashes the compiler, Swift 6.3.3.)
extension UIView {
    // (Not optimized: Swift 6.3.3 stops specializing the `any` for WebAssembly, "found verification error".)
    @_optimize(none) public func convert(_ point: CGPoint, to space: any UICoordinateSpace) -> CGPoint { convert(point, to: space as? UIView) }
    @_optimize(none) public func convert(_ point: CGPoint, from space: any UICoordinateSpace) -> CGPoint { convert(point, from: space as? UIView) }
    @_optimize(none) public func convert(_ rect: CGRect, to space: any UICoordinateSpace) -> CGRect { convert(rect, to: space as? UIView) }
    @_optimize(none) public func convert(_ rect: CGRect, from space: any UICoordinateSpace) -> CGRect { convert(rect, from: space as? UIView) }
}

/// Where views are in each other. (Where SwiftUI put the topmost one is not known here: it is at the screen's corner.)
@MainActor enum UIKitGeometry {
    /// Where the view's own coordinates start, in its topmost view's.
    static func origin(_ view: UIView?) -> CGPoint {
        var at = CGPoint.zero, next = view
        while let v = next, let over = v.superview {
            let shift = (over as? UIScrollView)?.contentOffset ?? over.bounds.origin
            at.x += v.frame.minX - shift.x; at.y += v.frame.minY - shift.y
            next = over
        }
        return at
    }

    static func value(_ name: Substring, _ a: [Any]) -> Any? {
        guard let view = a.first as? UIView else { return name.hasSuffix("oordinateSpace") ? ScreenSpace.shared : nil }
        switch name {
        case "UIView.convert(_:to:)", "UIView.convert(_:from:)":
            let one = origin(view), two = origin(Arguments.get(a, 2, UIView?.self) ?? nil), way: CGFloat = name.hasSuffix("to:)") ? 1 : -1
            let x = (one.x - two.x) * way, y = (one.y - two.y) * way
            if let rect = a[1] as? CGRect { return rect.offsetBy(dx: x, dy: y) }
            return (a[1] as? CGPoint).map { CGPoint(x: $0.x + x, y: $0.y + y) }
        case "UIView.point(inside:with:)": return Arguments.get(a, 1, CGPoint.self).map { view.bounds.contains($0) }
        case "UIView.hitTest(_:with:)":
            guard let point = Arguments.get(a, 1, CGPoint.self), !view.isHidden, view.isUserInteractionEnabled, view.alpha > 0.01, view.point(inside: point, with: nil) else { return nil }
            for child in view.subviews.reversed() { if let hit = child.hitTest(child.convert(point, from: view), with: nil) { return hit } }
            return view
        case "UIView.isDescendant(of:)":
            var next: UIView? = view
            while let v = next { if v === Arguments.get(a, 1, UIView.self) { return true }; next = v.superview }
            return false
        case "UIView.viewWithTag(_:)":
            if view.tag == Arguments.get(a, 1, Int.self) { return view }
            for child in view.subviews { if let found = child.viewWithTag(Arguments.get(a, 1) ?? 0) { return found } }
            return nil
        default: return nil
        }
    }
}
