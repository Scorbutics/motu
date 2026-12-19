// The lab's keyframe-curves probe: not a sample. KeyframeTimeline is keyframeAnimator's curve as a
// value, so its numbers are the platform's own: each line is one timeline's duration, then its value at
// evenly spaced times from its start to its end. Every kind of keyframe alone, and beside each other
// kind, where what one keyframe hands the next (its value, its velocity) shows.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif
import Foundation

struct KeyframeCurvesProbe: View {
    struct Pose {
        var x = 0.0
        var y = 5.0
        var size = CGSize(width: 1, height: 2)
    }

    /// NaN without its sign, which is the processor's: a keyframe that lasts no time divides by it.
    static func number(_ v: Double) -> String { v.isNaN ? "nan" : String(format: "%.3f", v) }

    static func line(
        _ name: String, from start: Double = 0, @KeyframesBuilder<Double> _ keyframes: () -> some Keyframes<Double>
    ) -> String {
        let timeline = KeyframeTimeline(initialValue: start, content: keyframes)
        let values = (0 ... 8).map { number(timeline.value(time: timeline.duration * Double($0) / 8)) }
        return "\(name) \(number(timeline.duration)): " + values.joined(separator: " ")
    }

    static var curves: [String] {
        [
            line("linear") { LinearKeyframe(10, duration: 1); LinearKeyframe(4, duration: 0.5) },
            line("eased") { LinearKeyframe(10, duration: 1, timingCurve: .easeInOut) },
            line("cubic") { CubicKeyframe(10, duration: 1) },
            line("cubic2") { CubicKeyframe(10, duration: 1); CubicKeyframe(4, duration: 1) },
            line("cubic3") { CubicKeyframe(10, duration: 1); CubicKeyframe(14, duration: 0.5); CubicKeyframe(2, duration: 0.5) },
            line("cubicUp") { CubicKeyframe(2, duration: 1); CubicKeyframe(10, duration: 1); CubicKeyframe(11, duration: 2) },
            line("cubicV") { CubicKeyframe(10, duration: 1, startVelocity: 20, endVelocity: -8) },
            line("cubicV2") { CubicKeyframe(10, duration: 1, endVelocity: 6); CubicKeyframe(4, duration: 1) },
            line("cubicV3") { CubicKeyframe(10, duration: 1); CubicKeyframe(4, duration: 1, startVelocity: 6) },
            line("spring") { SpringKeyframe(10) },
            line("bouncy") { SpringKeyframe(10, duration: 0.5, spring: .bouncy) },
            line("springV") { SpringKeyframe(10, duration: 0.4, spring: .smooth, startVelocity: 50) },
            line("spring2") { SpringKeyframe(10, duration: 0.2, spring: .snappy); SpringKeyframe(4, duration: 0.4, spring: .snappy) },
            line("springEnd") { SpringKeyframe(10, duration: 0.2); SpringKeyframe(4) },
            line("linCubic") { LinearKeyframe(10, duration: 1); CubicKeyframe(4, duration: 1) },
            line("cubicLin") { CubicKeyframe(10, duration: 1); LinearKeyframe(4, duration: 1) },
            line("easeCubic") { LinearKeyframe(10, duration: 1, timingCurve: .easeIn); CubicKeyframe(4, duration: 1) },
            line("linSpring") { LinearKeyframe(10, duration: 0.4); SpringKeyframe(4, duration: 0.4) },
            line("cubicSpring") { CubicKeyframe(10, duration: 0.4); SpringKeyframe(4, duration: 0.4) },
            line("cubicVSpring") { CubicKeyframe(10, duration: 0.4, endVelocity: 30); SpringKeyframe(4, duration: 0.4) },
            line("springCubic") { SpringKeyframe(10, duration: 0.2); CubicKeyframe(4, duration: 0.6) },
            line("springLin") { SpringKeyframe(10, duration: 0.2); LinearKeyframe(4, duration: 0.6) },
            line("move") { MoveKeyframe(3); LinearKeyframe(10, duration: 1) },
            line("moveMid") { LinearKeyframe(10, duration: 0.5); MoveKeyframe(2); LinearKeyframe(6, duration: 0.5) },
            line("moveCubic") { CubicKeyframe(10, duration: 0.5); MoveKeyframe(2); CubicKeyframe(6, duration: 0.5) },
            line("moveSpring") { SpringKeyframe(10, duration: 0.2); MoveKeyframe(2); SpringKeyframe(6, duration: 0.6) },
            line("bouncyEnd") { SpringKeyframe(10, spring: .bouncy) },
            line("cubicSpringEnd") { CubicKeyframe(10, duration: 0.4); SpringKeyframe(4) },
            line("cubicSpringEnd2") { CubicKeyframe(10, duration: 0.8); SpringKeyframe(4) },
            line("cubicSpringV") { CubicKeyframe(10, duration: 0.4); SpringKeyframe(4, duration: 0.4, startVelocity: 12) },
            line("springCubic2") { SpringKeyframe(10, duration: 0.2); CubicKeyframe(4, duration: 0.3); CubicKeyframe(8, duration: 0.3) },
            line("moveOnly", from: 1) { MoveKeyframe(7) },
            line("zero") { LinearKeyframe(10, duration: 0); CubicKeyframe(4, duration: 1) },
            line("zeroLinear") { LinearKeyframe(10, duration: 0) },
            line("loop") { for i in 1 ... 3 { LinearKeyframe(Double(i * i), duration: 0.25) } },
            line("either") { if curvesAreLinear { LinearKeyframe(8, duration: 1) } else { CubicKeyframe(6, duration: 1) } },
        ]
    }

    static var curvesAreLinear: Bool { number(1).isEmpty }

    /// Tracks of different lengths on one value: which holds, how long it all lasts, and what is asked
    /// outside of it.
    static var tracks: [String] {
        let timeline = KeyframeTimeline(initialValue: Pose()) {
            KeyframeTrack(\.x) { LinearKeyframe(10, duration: 1) }
            KeyframeTrack(\.y) { LinearKeyframe(9, duration: 0.25); CubicKeyframe(1, duration: 0.25) }
            KeyframeTrack(\.size) { CubicKeyframe(CGSize(width: 5, height: 10), duration: 2) }
        }
        let moved = KeyframeTimeline(initialValue: 0.0) { LinearKeyframe(10, duration: 1); MoveKeyframe(2) }
        func pose(_ p: Pose) -> String {
            [p.x, p.y, Double(p.size.width), Double(p.size.height)].map(number).joined(separator: " ")
        }
        return [
            "tracks \(number(timeline.duration)), before \(pose(timeline.value(time: -1)))",
            "at 0.4 \(pose(timeline.value(time: 0.4))), 1.5 \(pose(timeline.value(time: 1.5)))",
            "half \(pose(timeline.value(progress: 0.5))), after \(pose(timeline.value(time: 3)))",
            "progress 2 \(pose(timeline.value(progress: 2)))",
            "move last, at its end \(number(moved.value(time: 1))), after \(number(moved.value(time: 1.5)))",
        ]
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            ForEach(Self.curves + Self.tracks, id: \.self) { Text($0).fixedSize() }
        }
        .font(.system(size: 10))
        .padding(4)
    }
}
