// What a UIKit view draws, how it is laid out, and what observes it (Sources/Device/UIKit/Drawing.swift,
// Layout.swift, Presenting.swift). Sizes of text need the engine (SwiftUI's UIKitCanvas), which is not here.
import AppleAdditions
import Foundation
import MotuCoreGraphics
import UIKit
import XCTest

private final class Dial: UIView {
    var laidOut = 0
    override func layoutSubviews() { laidOut += 1 }
    override func draw(_ rect: CGRect) {
        let context = UIGraphicsGetCurrentContext()!
        context.saveGState()
        context.translateBy(x: 10, y: 20)
        UIColor(red: 1, green: 0, blue: 0, alpha: 0.5).setFill()
        UIBezierPath(rect: CGRect(x: 0, y: 0, width: 5, height: 5)).fill()
        context.restoreGState()
        let line = UIBezierPath()
        line.move(to: .zero); line.addLine(to: CGPoint(x: rect.width, y: 0)); line.lineWidth = 3
        line.stroke()
        ("Hi" as NSString).draw(at: CGPoint(x: 1, y: 2), withAttributes: [.font: UIFont.boldSystemFont(ofSize: 20)])
    }
}

@MainActor private final class Watcher: NSObject, KeyPathObserving {
    var seen: [String] = []
    func observeValue(forKeyPath keyPath: String?, of object: Any?, change: [NSKeyValueChangeKey: Any]?, context: UnsafeMutableRawPointer?) { seen.append(keyPath ?? "") }
}

// (Each is on the main actor by hand: corelibs-XCTest cannot list a class whose tests are declared so.)
final class DrawingTests: XCTestCase {
    /// What an app draws into an image is painted when it asks for the image (the renderer does it: here, one that notes it).
    func testAnImageIsWhatIsDrawnIntoIt() { MainActor.assumeIsolated {
        nonisolated(unsafe) var painted: [(count: Int, size: CGSize, scale: CGFloat, opaque: Bool)] = []
        let before = CGPicture.paint
        CGPicture.paint = { painted.append(($0.count, $1, $2, $3)); return Data([1]) }
        defer { CGPicture.paint = before }

        let format = UIGraphicsImageRendererFormat()
        format.scale = 2; format.opaque = true
        let image = UIGraphicsImageRenderer(size: CGSize(width: 30, height: 20), format: format).image { context in
            XCTAssertTrue(UIGraphicsGetCurrentContext() === context.cgContext)
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 5, height: 5))
            context.cgContext.fillEllipse(in: CGRect(x: 5, y: 5, width: 5, height: 5))
        }
        XCTAssertNil(UIGraphicsGetCurrentContext())
        XCTAssertEqual(painted.last?.count, 2)
        XCTAssertEqual(painted.last?.size, CGSize(width: 30, height: 20))
        XCTAssertEqual(painted.last?.scale, 2)
        XCTAssertEqual(painted.last?.opaque, true)
        XCTAssertEqual(image.scale, 2)
        XCTAssertEqual(image.pngData(), Data([1]))

        // The older way, one inside another; without options a pixel is a point.
        UIGraphicsBeginImageContext(CGSize(width: 8, height: 8))
        UIGraphicsBeginImageContextWithOptions(CGSize(width: 4, height: 4), false, 0)
        UIRectFill(CGRect(x: 0, y: 0, width: 1, height: 1))
        XCTAssertNotNil(UIGraphicsGetImageFromCurrentImageContext())
        XCTAssertEqual(painted.last?.scale, 3)
        UIGraphicsEndImageContext()
        XCTAssertNotNil(UIGraphicsGetImageFromCurrentImageContext())
        XCTAssertEqual(painted.last?.count, 0)
        XCTAssertEqual(painted.last?.scale, 1)
        UIGraphicsEndImageContext()
        XCTAssertNil(UIGraphicsGetImageFromCurrentImageContext())

        // A bitmap context of its own, whose y goes up.
        let bitmap = CGContext(data: nil, width: 10, height: 6, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: 1)
        bitmap?.fill(CGRect(x: 0, y: 0, width: 1, height: 1))
        XCTAssertEqual(bitmap?.width, 10)
        if let bitmap, case let .fill(path, _, _)? = CGRecording.drawings(in: bitmap).first?.what {
            XCTAssertEqual(path.boundingBox, CGRect(x: 0, y: 5, width: 1, height: 1))
        } else { XCTFail("nothing drawn") }
        XCTAssertNotNil(bitmap?.makeImage())
    } }

    func testADrawnViewIsRecordedInItsOwnCoordinates() { MainActor.assumeIsolated {
        let view = Dial(); view.frame = CGRect(x: 50, y: 50, width: 100, height: 40)
        let drawn = UIKitDrawing.drawings(of: view)
        guard drawn.count == 3, case let .fill(path, _, .color(red)) = drawn[0].what, case let .stroke(_, stroke, .color(black)) = drawn[1].what, case let .other(thing, place) = drawn[2].what else {
            return XCTFail("\(drawn.map(\.what))")
        }
        XCTAssertEqual(path.boundingBox, CGRect(x: 10, y: 20, width: 5, height: 5))
        XCTAssertEqual(red, [1, 0, 0, 0.5])
        XCTAssertEqual(stroke.width, 3)
        XCTAssertEqual(black, [0, 0, 0, 1], "the context's colours are black until the view sets one, and back after restoreGState")
        XCTAssertEqual((thing as? UIKitString)?.string.string, "Hi")
        XCTAssertEqual(place.origin, CGPoint(x: 1, y: 2))
    } }

    func testFontsKeepTheirSizesAndTraits() { MainActor.assumeIsolated {
        XCTAssertEqual(UIFont.preferredFont(forTextStyle: .title1).pointSize, 28)
        XCTAssertEqual(UIFont.systemFont(ofSize: 12, weight: .semibold).withSize(30).motuFace.weight, 6)
        let bold = UIFont.systemFont(ofSize: 12).fontDescriptor.withSymbolicTraits(.traitBold)!
        XCTAssertEqual(UIFont(descriptor: bold, size: 0).motuFace, UIFont.boldSystemFont(ofSize: 12).motuFace, "a size of 0 is the descriptor's")
        XCTAssertEqual(UIFont(name: "Inter-Bold", size: 18)?.fontName, "Inter-Bold")
    } }

    func testColoursGiveTheirComponents() { MainActor.assumeIsolated {
        var h: CGFloat = 0, s: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        XCTAssertTrue(UIColor(red: 0, green: 0.5, blue: 0, alpha: 1).getHue(&h, saturation: &s, brightness: &b, alpha: &a))
        XCTAssertEqual([h, s, b, a], [1.0 / 3, 1, 0.5, 1])
    } }

    func testConstraintsPlaceSubviews() { MainActor.assumeIsolated {
        let parent = UIView(), child = Dial(), side = UIView()
        parent.frame = CGRect(x: 0, y: 0, width: 200, height: 100)
        parent.addSubview(child); parent.addSubview(side)
        NSLayoutConstraint.activate([
            child.leadingAnchor.constraint(equalTo: parent.leadingAnchor, constant: 10),
            child.widthAnchor.constraint(equalTo: parent.widthAnchor, multiplier: 0.5),
            child.centerYAnchor.constraint(equalTo: parent.centerYAnchor),
            child.heightAnchor.constraint(equalToConstant: 20),
            side.leadingAnchor.constraint(equalTo: child.trailingAnchor, constant: 5),
            side.trailingAnchor.constraint(equalTo: parent.trailingAnchor),
            side.topAnchor.constraint(equalTo: child.topAnchor),
            side.bottomAnchor.constraint(equalTo: parent.bottomAnchor, constant: -10),
        ])
        parent.layoutIfNeeded()
        XCTAssertEqual(child.frame, CGRect(x: 10, y: 40, width: 100, height: 20))
        XCTAssertEqual(side.frame, CGRect(x: 115, y: 40, width: 85, height: 50))
        XCTAssertEqual(child.laidOut, 1)
        XCTAssertEqual(child.convert(CGPoint(x: 1, y: 1), to: parent), CGPoint(x: 11, y: 41))
        XCTAssertTrue(parent.hitTest(CGPoint(x: 20, y: 50), with: nil) === child)
        XCTAssertTrue(parent.hitTest(CGPoint(x: 5, y: 5), with: nil) === parent)
    } }

    func testAViewSaysItsFrameChangedToWhoObservesIt() { MainActor.assumeIsolated {
        let view = UIView(), watcher = Watcher()
        view.addObserver(watcher, forKeyPath: "bounds", options: .new, context: nil)
        view.frame = CGRect(x: 0, y: 0, width: 10, height: 10)
        view.removeObserver(watcher, forKeyPath: "bounds")
        view.frame = CGRect(x: 0, y: 0, width: 20, height: 10)
        XCTAssertEqual(watcher.seen, ["bounds"])
    } }

    func testTheAppsWindowPresentsAnAlert() { MainActor.assumeIsolated {
        let root = UIKitWindow.open()
        XCTAssertTrue(UIApplication.shared.windows.first?.rootViewController === root)
        XCTAssertTrue((UIApplication.shared.connectedScenes.first as? UIWindowScene)?.keyWindow?.rootViewController === root)
        let alert = UIAlertController(title: "Delete?", message: nil, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Yes", style: .destructive))
        alert.addTextField { $0.placeholder = "Why" }
        root.present(alert, animated: true)
        XCTAssertTrue(root.presentedViewController === alert && alert.presentingViewController === root)
        XCTAssertEqual(alert.actions.map(\.title), ["Yes"])
        XCTAssertEqual(alert.textFields?.first?.placeholder, "Why")
        alert.dismiss(animated: true)
        XCTAssertNil(root.presentedViewController)
    } }

    /// From a controller a SwiftUI page holds (Welcome-Sheet), as from one inside another: the window's root presents.
    func testAControllerInsideAPagePresentsOverTheRoot() { MainActor.assumeIsolated {
        let root = UIKitWindow.open(), held = UIViewController(), sheet = UIViewController()
        held.present(sheet, animated: true)
        XCTAssertTrue(root.presentedViewController === sheet && sheet.presentingViewController === root)
        XCTAssertTrue(held.presentedViewController === sheet)
        // Over the sheet, and gone from both by who asked for it.
        let other = UIViewController(), above = UIViewController()
        other.present(above, animated: true)
        XCTAssertTrue(sheet.presentedViewController === above)
        other.dismiss(animated: true)
        XCTAssertNil(sheet.presentedViewController)
        held.dismiss(animated: true)
        XCTAssertNil(root.presentedViewController)
        XCTAssertNil(held.presentedViewController)
    } }
}
