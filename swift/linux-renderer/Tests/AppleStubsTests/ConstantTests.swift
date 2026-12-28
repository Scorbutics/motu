// What a stub answers for a constant and for a live activity: no two constants are equal, an activity is what the app said.
import ActivityKit
import AppleStubs
import AVFAudio
import CloudKit
import Foundation
import XCTest

final class ConstantTests: XCTestCase {
    func testKeysAreNotEqual() {
        XCTAssertEqual([AVFormatIDKey: 1, AVSampleRateKey: 2, AVNumberOfChannelsKey: 3].count, 3)
        XCTAssertNotEqual(AVAudioSession.interruptionNotification, AVAudioSession.routeChangeNotification)
    }

    func testAFailingCallThrows() {
        XCTAssertThrowsError(try Stub.attempt(nil, "Module.f()") as ConstantTests)
    }

    private struct Ride: ActivityAttributes {
        struct ContentState: Codable, Hashable { var minutes: Int }
        var name: String
    }

    func testAnActivityIsWhatTheAppSays() async throws {
        let activity = try Activity.request(attributes: Ride(name: "Bus"), content: ActivityContent(state: Ride.ContentState(minutes: 4), staleDate: nil))
        XCTAssertEqual(activity.attributes.name, "Bus")
        XCTAssertEqual(activity.content.state.minutes, 4)
        await activity.update(using: Ride.ContentState(minutes: 3))
        XCTAssertEqual(Activity<Ride>.activities.map(\.contentState.minutes), [3])
        await activity.end(nil, dismissalPolicy: .immediate)
        XCTAssertEqual(activity.activityState, .ended)
        XCTAssertTrue(Activity<Ride>.activities.isEmpty)
    }
}
