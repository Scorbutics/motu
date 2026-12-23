// The kind-B stubs as an app uses them: defaults (the Simulator's own answers), knobs, witnesses, and
// callbacks delivered later on the main queue (docs/proposals/ios-apple-stubs.md).
import AVFAudio
import AppleStubs
import CoreHaptics
import Foundation
import GameKit
import Network
import Speech
import UIKit
import UserNotifications
import XCTest

final class BehaviourTests: XCTestCase {
    override func setUp() { Knobs.reset(); _ = Witnesses.take() }

    /// Runs the main queue until `done` or a second has passed.
    private func drain(until done: () -> Bool) {
        let end = Date().addingTimeInterval(1)
        while !done(), Date() < end { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
    }

    @MainActor func testGameCenterSignedOutByDefaultThenByKnob() {
        XCTAssertFalse(GKLocalPlayer.local.isAuthenticated)
        XCTAssertTrue(GKLocalPlayer.local === GKLocalPlayer.local, "the local player is one object")
        var answered: (any Error)?? = .none
        GKLocalPlayer.local.authenticateHandler = { _, error in answered = .some(error) }
        drain { answered != nil }
        XCTAssertNotNil(answered ?? nil, "signed out: GameKit answers with an error")
        XCTAssertEqual(Witnesses.take().map { $0["text"] as? String }, ["Sign-in asked: not signed in"])

        Knobs.set(["gameCenter": ["signedIn": true, "player": "Ana"]])
        XCTAssertTrue(GKLocalPlayer.local.isAuthenticated)
        XCTAssertEqual(GKLocalPlayer.local.alias, "Ana")
        var submitted = false
        GKLeaderboard.submitScore(42, context: 0, player: GKLocalPlayer.local, leaderboardIDs: ["best"]) { error in
            XCTAssertNil(error); submitted = true
        }
        XCTAssertFalse(submitted, "a completion handler is called later, never during the call")
        drain { submitted }
        XCTAssertTrue(submitted)
        XCTAssertEqual(Witnesses.take().last?["text"] as? String, "Score 42 submitted to best")
    }

    func testStubValuesAreEqualByCaseAndPayload() {
        XCTAssertEqual(NWPath.Status.satisfied, .satisfied)
        XCTAssertNotEqual(NWPath.Status.satisfied, .unsatisfied)
        XCTAssertNotEqual(NWEndpoint.Host.name("a", nil), .name("b", nil))
        XCTAssertEqual(NWEndpoint.Host.name("a", nil), .name("a", nil))
    }

    func testThePathMonitorIsOnlineUnlessAKnobSaysOtherwise() {
        for (knob, status) in [(nil, NWPath.Status.satisfied), ("unsatisfied", .unsatisfied)] {
            if let knob { Knobs.set(["network": ["status": knob]]) }
            let monitor = NWPathMonitor()
            nonisolated(unsafe) var told: NWPath.Status?
            monitor.pathUpdateHandler = { told = $0.status }
            monitor.start(queue: .main)
            XCTAssertNil(told, "told later, never during the call")
            drain { told != nil }
            XCTAssertEqual(told, status)
        }
    }

    func testHapticsUnsupportedByDefault() throws {
        XCTAssertFalse(CHHapticEngine.capabilitiesForHardware().supportsHaptics)
        Knobs.set(["haptics": ["supported": true]])
        XCTAssertTrue(CHHapticEngine.capabilitiesForHardware().supportsHaptics)
        let engine = try CHHapticEngine()
        try engine.start()
        let pattern = try CHHapticPattern(events: [CHHapticEvent(eventType: .hapticTransient, parameters: [], relativeTime: 0)], parameters: [])
        try engine.makePlayer(with: pattern).start(atTime: 0)
        XCTAssertEqual(Witnesses.take().compactMap { $0["text"] as? String }, ["Engine started", "Pattern played (1 event(s))"])
    }

    func testNotificationsPermissionAndSchedule() {
        let center = UNUserNotificationCenter.current()
        XCTAssertTrue(center === UNUserNotificationCenter.current())
        Knobs.set(["permissions": ["notifications": "granted"]])
        var granted: Bool?
        center.requestAuthorization(options: [.alert]) { ok, _ in granted = ok }
        drain { granted != nil }
        XCTAssertEqual(granted, true)
        let content = UNMutableNotificationContent()
        content.title = "Stand up"
        center.add(UNNotificationRequest(identifier: "r1", content: content, trigger: nil))
        XCTAssertEqual(Witnesses.take().compactMap { $0["text"] as? String }, ["Permission asked: granted", "Notification scheduled: Stand up (r1)"])
    }

    func testSpeechHearsTheTranscriptKnob() {
        XCTAssertEqual(SFSpeechRecognizer.authorizationStatus(), .notDetermined)
        Knobs.set(["permissions": ["speech": "granted"], "speech": ["transcript": "hello there"]])
        var heard: String?
        _ = SFSpeechRecognizer()?.recognitionTask(with: SFSpeechAudioBufferRecognitionRequest()) { result, _ in
            heard = result?.bestTranscription.formattedString
        }
        drain { heard != nil }
        XCTAssertEqual(heard, "hello there")
    }

    @MainActor func testClipboardHoldsTheKnobThenWhatTheAppCopies() {
        XCTAssertNil(UIPasteboard.general.string, "a fresh Simulator's pasteboard is empty")
        Knobs.reset()
        Knobs.set(["clipboard": "Copied in another app"])
        XCTAssertEqual(UIPasteboard.general.string, "Copied in another app")
        UIPasteboard.general.string = "Mine"
        XCTAssertEqual(UIPasteboard.general.string, "Mine")
        XCTAssertEqual(Witnesses.take().map { $0["text"] as? String }, ["Copied “Mine”"])
        Knobs.reset()
        XCTAssertNil(UIPasteboard.general.string, "a new mount is a fresh device")
    }

    func testAudioSessionPlayerAndSpeechAreWitnessed() throws {
        let session = AVAudioSession.sharedInstance()
        XCTAssertTrue(session === AVAudioSession.sharedInstance(), "one session per app")
        XCTAssertEqual(session.category, .soloAmbient, "AVAudioSession's documented default")
        try session.setCategory(.playback, mode: .default, options: [.duckOthers])
        try session.setActive(true)
        XCTAssertEqual(session.category, .playback)

        let player = try AVAudioPlayer(contentsOf: URL(fileURLWithPath: "/sounds/ding.wav"))
        XCTAssertFalse(player.isPlaying)
        XCTAssertTrue(player.play())
        XCTAssertTrue(player.isPlaying)
        player.stop()
        XCTAssertFalse(player.isPlaying)

        AVSpeechSynthesizer().speak(AVSpeechUtterance(string: "Hello"))
        XCTAssertEqual(Witnesses.take().map { $0["text"] as? String },
                       ["Category playback, mode default", "Session activated", "Played ding.wav", "Stopped ding.wav", "Spoke “Hello”"])
    }

    func testMicrophonePermissionUndeterminedByDefaultThenByKnob() {
        let session = AVAudioSession.sharedInstance()
        XCTAssertEqual(session.recordPermission, .undetermined, "the Simulator's own answer")
        Knobs.set(["permissions": ["microphone": "granted"]])
        XCTAssertEqual(session.recordPermission, .granted)
        var granted: Bool?
        session.requestRecordPermission { granted = $0 }
        drain { granted != nil }
        XCTAssertEqual(granted, true)
        XCTAssertEqual(Witnesses.take().compactMap { $0["text"] as? String }, ["Permission asked: granted"])
    }

    @MainActor func testAViewControllerMakesItsViewWhenItIsFirstRead() {
        final class Screen: UIViewController {
            var loads = 0
            override func viewDidLoad() { loads += 1; view.addSubview(UIView(frame: CGRect(x: 10, y: 20, width: 30, height: 40))) }
        }
        let screen = Screen()
        XCTAssertEqual(screen.loads, 0)
        XCTAssertEqual(screen.view.subviews.count, 1)
        _ = screen.view
        XCTAssertEqual(screen.loads, 1)
    }

    @MainActor func testAViewHasOneSuperviewAndItsFrameBoundsAndCentreAgree() {
        let a = UIView(), b = UIView(), child = UIView(frame: CGRect(x: 10, y: 20, width: 30, height: 40))
        a.addSubview(child)
        b.addSubview(child)
        XCTAssertTrue(a.subviews.isEmpty)
        XCTAssertTrue(child.superview === b)
        XCTAssertEqual(child.bounds, CGRect(x: 0, y: 0, width: 30, height: 40))
        XCTAssertEqual(child.center, CGPoint(x: 25, y: 40))
        child.center = CGPoint(x: 50, y: 50)
        XCTAssertEqual(child.frame, CGRect(x: 35, y: 30, width: 30, height: 40))
        child.removeFromSuperview()
        XCTAssertNil(child.superview)
        XCTAssertTrue(b.subviews.isEmpty)
    }

    /// An image read from a file has its size and a CGImage of it (Kingfisher takes both), and the image made
    /// from that CGImage again is still one.
    @MainActor func testAnImageHasItsSizeAndItsCGImage() throws {
        // A 1 by 1 PNG.
        let png = try XCTUnwrap(Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="))
        let image = try XCTUnwrap(UIImage(data: png))
        XCTAssertEqual(image.size, CGSize(width: 1, height: 1))
        let bitmap = try XCTUnwrap(image.cgImage)
        XCTAssertEqual(bitmap.width, 1)
        XCTAssertEqual(bitmap.height, 1)
        XCTAssertEqual(UIImage(cgImage: bitmap).size, CGSize(width: 1, height: 1))
    }

    @MainActor func testTheSettingsLinkIsAURL() {
        XCTAssertNotNil(URL(string: UIApplication.openSettingsURLString))
    }
}
