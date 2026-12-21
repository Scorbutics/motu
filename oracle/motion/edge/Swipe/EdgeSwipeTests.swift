// A finger from the Simulator's leading edge, on the lab host that oracle/motion/run.mjs left showing
// BackSwipeProbe's pushed level. XCTest's documented gesture synthesis (press, then drag at a velocity) on
// the running app: the probe samples what UIKit does with it. Outputs only.
import XCTest

final class EdgeSwipeTests: XCTestCase {
    func testBackSwipe() throws {
        let env = ProcessInfo.processInfo.environment
        let app = XCUIApplication(bundleIdentifier: env["MOTU_LAB_BUNDLE"] ?? "dev.motu.lagoon.samples")
        app.activate()
        // The probe's pushed level: its text, once the lab host is in front again.
        XCTAssertTrue(app.staticTexts["Swipe from the leading edge"].waitForExistence(timeout: 60),
                      "the back-swipe probe's pushed level is not showing")
        let y = Double(env["MOTU_SWIPE_Y"] ?? "420") ?? 420
        let to = Double(env["MOTU_SWIPE_TO"] ?? "330") ?? 330
        let speed = Double(env["MOTU_SWIPE_SPEED"] ?? "800") ?? 800
        let origin = app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
        let start = origin.withOffset(CGVector(dx: 0, dy: y))
        let end = origin.withOffset(CGVector(dx: to, dy: y))
        start.press(forDuration: 0.05, thenDragTo: end, withVelocity: XCUIGestureVelocity(rawValue: CGFloat(speed)),
                    thenHoldForDuration: 0)
        print("MOTU_EDGE_SWIPE done y=\(y) to=\(to) speed=\(speed)")
    }
}
