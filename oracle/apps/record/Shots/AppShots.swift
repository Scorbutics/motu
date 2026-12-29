// Opens the app MOTU_BUNDLE, already installed, and goes through MOTU_SCREENS (screens.json's `screens`): for
// each, a tap on the first of its texts that is there, a wait, then a picture and the tree XCTest reads (its
// documented snapshot: label, value, type and frame in points). Outputs only. Both are written to MOTU_OUT
// (a Simulator's process writes to the Mac's disk) and attached to the test's result, should that be refused.
// A text that is not there is said, and the next screen tried from where the app is.
import XCTest

final class AppShots: XCTestCase {
    struct Screen: Decodable {
        var name: String
        var ios: [String]?
    }

    func testScreens() throws {
        let env = ProcessInfo.processInfo.environment
        let app = XCUIApplication(bundleIdentifier: try XCTUnwrap(env["MOTU_BUNDLE"]))
        let screens = try JSONDecoder().decode([Screen].self, from: Data(try XCTUnwrap(env["MOTU_SCREENS"]).utf8))
        let out = env["MOTU_OUT"].map { URL(fileURLWithPath: $0) }
        app.launch()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 60))
        Thread.sleep(forTimeInterval: 5)
        for (index, screen) in screens.enumerated() {
            var tapped = screen.ios == nil ? "launch" : nil
            for text in screen.ios ?? [] where tapped == nil {
                if tap(text, in: app) { tapped = text }
            }
            Thread.sleep(forTimeInterval: 2.5)
            guard app.state == .runningForeground else {
                print("MOTU_SHOT \(index) \(screen.name): the app is not running")
                XCTFail("\(screen.name): the app is not running")
                return
            }
            print("MOTU_SHOT \(index) \(screen.name): \(tapped.map { "tapped \($0)" } ?? "NOTHING TO TAP")")
            let picture = XCUIScreen.main.screenshot().pngRepresentation
            var record: [String: Any] = ["name": screen.name, "tapped": tapped ?? NSNull()]
            if let tree = try? app.snapshot() { record["tree"] = Self.describe(tree) }
            let json = try JSONSerialization.data(withJSONObject: record, options: [.prettyPrinted, .sortedKeys])
            for (data, kind, type) in [(picture, "png", "public.png"), (json, "json", "public.json")] {
                let name = "\(index).\(kind)"
                if let out { try? data.write(to: out.appendingPathComponent(name)) }
                let attachment = XCTAttachment(data: data, uniformTypeIdentifier: type)
                attachment.name = name
                attachment.lifetime = .keepAlways
                add(attachment)
            }
        }
    }

    /// A finger on what says `text` (a button first, then anything), or at `@x,y` points; `(swipe)`: down the
    /// screen's middle from its top, which puts a sheet away; `(relaunch)`: the app from its start, `(relaunch -a -b)`:
    /// with launch arguments, as its own UI tests give it (its sample data, say), kept from then on; `=text`:
    /// typed into the field that has the keyboard (`\n`: its return key).
    private func tap(_ text: String, in app: XCUIApplication) -> Bool {
        if text == "(swipe)" {
            let middle = app.coordinate(withNormalizedOffset: .zero)
            middle.withOffset(CGVector(dx: 201, dy: 80)).press(forDuration: 0.05, thenDragTo: middle.withOffset(CGVector(dx: 201, dy: 794)))
            return true
        }
        // `(drag x,y x,y)`: a finger held a moment at a point, taken to another and lifted there.
        // `(carry x,y x,y)`: held as long as a press first, as a row is lifted.
        if text.hasPrefix("(drag ") || text.hasPrefix("(carry ") {
            let n = text.drop { $0 != " " }.split(whereSeparator: { " ,)".contains($0) }).compactMap { Double($0) }
            guard n.count == 4 else { return false }
            let screen = app.coordinate(withNormalizedOffset: .zero)
            screen.withOffset(CGVector(dx: n[0], dy: n[1])).press(forDuration: text.hasPrefix("(carry ") ? 1.2 : 0.4, thenDragTo: screen.withOffset(CGVector(dx: n[2], dy: n[3])), withVelocity: .slow, thenHoldForDuration: 0.2)
            return true
        }
        if text == "(relaunch)" || text.hasPrefix("(relaunch -") {
            app.terminate()
            if text != "(relaunch)" { app.launchArguments = text.dropFirst("(relaunch ".count).dropLast().split(separator: " ").map(String.init) }
            app.launch()
            return app.wait(for: .runningForeground, timeout: 30)
        }
        // `(press) text`: a finger held on it; `(swipe left) text`, `(swipe right) text`: from its middle to that
        // side, 90 points; `(swipe left far) text`: across the screen.
        for (does, dx) in [("(press) ", 0), ("(swipe left) ", -90), ("(swipe right) ", 90), ("(swipe left far) ", -330)] where text.hasPrefix(does) {
            let element = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", String(text.dropFirst(does.count)))).firstMatch
            guard element.waitForExistence(timeout: 3) else { return false }
            let from = dx == -330 ? app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 370, dy: element.frame.midY)) : element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            if dx == 0 { from.press(forDuration: 1.2) } else { from.press(forDuration: 0.05, thenDragTo: from.withOffset(CGVector(dx: dx, dy: 0)), withVelocity: .slow, thenHoldForDuration: 0.1) }
            return true
        }
        if text.hasPrefix("=") {
            guard app.keyboards.firstMatch.waitForExistence(timeout: 5) else { return false }
            app.typeText(text.dropFirst().replacingOccurrences(of: "\\n", with: "\n"))
            return true
        }
        if text.hasPrefix("@") {
            let parts = text.dropFirst().split(separator: ",").compactMap { Double($0) }
            guard parts.count == 2 else { return false }
            app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: parts[0], dy: parts[1])).tap()
            return true
        }
        // A field with no text says nothing: it is known by its prompt; one with some, by that.
        for field in [app.textFields, app.secureTextFields, app.textViews] {
            let element = field.matching(NSPredicate(format: "placeholderValue == %@ OR value == %@", text, text)).firstMatch
            guard element.exists else { continue }
            element.tap()
            return true
        }
        let exact = NSPredicate(format: "label == %@", text), says = NSPredicate(format: "label CONTAINS %@", text)
        for query in [app.buttons.matching(exact), app.buttons.matching(says), app.descendants(matching: .any).matching(exact),
                      app.descendants(matching: .any).matching(says)] {
            let element = query.firstMatch
            guard element.waitForExistence(timeout: 3) else { continue }
            element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            return true
        }
        return false
    }

    private static func describe(_ element: any XCUIElementSnapshot) -> [String: Any] {
        let f = element.frame
        func number(_ v: CGFloat) -> Double { v.isFinite ? Double(v) : 0 }
        var node: [String: Any] = [
            "type": element.elementType.rawValue, "label": element.label,
            "frame": [number(f.minX), number(f.minY), number(f.width), number(f.height)],
        ]
        if let value = element.value { node["value"] = "\(value)" }
        if !element.isEnabled { node["disabled"] = true }
        if !element.children.isEmpty { node["children"] = element.children.map(describe) }
        return node
    }
}
