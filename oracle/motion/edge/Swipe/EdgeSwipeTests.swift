// Fingers from the Simulator's leading edge, on the lab host that oracle/motion/run.mjs left showing
// BackSwipeProbe's pushed level. XCTest's documented gesture synthesis (press, then drag at a velocity) on
// the running app: the probe samples what UIKit does with each. Outputs only.
//
// MOTU_SWIPES: the swipes, in order, "to:speed" pairs separated by ";" (points from the leading edge the
// finger is lifted at, and its speed in points a second). Each waits for the pushed level (the probe pushes
// it again a second after a pop), then for the motion it starts to end.
import XCTest

final class EdgeSwipeTests: XCTestCase {
    func testBackSwipe() throws {
        let env = ProcessInfo.processInfo.environment
        let app = XCUIApplication(bundleIdentifier: env["MOTU_LAB_BUNDLE"] ?? "dev.motu.lagoon.samples")
        app.activate()
        let y = Double(env["MOTU_SWIPE_Y"] ?? "420") ?? 420
        let swipes: [(to: Double, speed: Double)] = (env["MOTU_SWIPES"] ?? "330:800")
            .split(separator: ";")
            .compactMap { pair in
                let parts = pair.split(separator: ":").compactMap { Double($0) }
                return parts.count == 2 ? (parts[0], parts[1]) : nil
            }
        let pushed = app.staticTexts["Swipe from the leading edge"]
        let origin = app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
        for (index, swipe) in swipes.enumerated() {
            XCTAssertTrue(pushed.waitForExistence(timeout: 30), "swipe \(index): the probe's pushed level is not showing")
            // The level settled (pushed again without animation, or back from the last swipe).
            Thread.sleep(forTimeInterval: 0.8)
            let start = origin.withOffset(CGVector(dx: 0, dy: y))
            let end = origin.withOffset(CGVector(dx: swipe.to, dy: y))
            start.press(forDuration: 0.05, thenDragTo: end, withVelocity: XCUIGestureVelocity(rawValue: CGFloat(swipe.speed)),
                        thenHoldForDuration: 0)
            print("MOTU_EDGE_SWIPE \(index) done y=\(y) to=\(swipe.to) speed=\(swipe.speed)")
            Thread.sleep(forTimeInterval: 2.0)
        }
    }
}
