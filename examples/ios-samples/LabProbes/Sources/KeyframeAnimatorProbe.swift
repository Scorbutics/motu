// The lab's keyframe-animator probe: not a sample. Animators at rest, each saying the value it rests at:
// one never triggered, one triggered as it appears, one that runs once, one whose keyframes start from the
// value they are given, and a view moved and faded by two tracks. Nothing here repeats: a repeating
// animator never rests, so no two captures of one would agree.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif
import Foundation

struct KeyframeAnimatorProbe: View {
    struct Pose {
        var x = 0.0
        var opacity = 1.0
    }

    @State private var runs = 0

    static func number(_ v: Double) -> String { String(format: "%.2f", v) }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            KeyframeAnimator(initialValue: 1.0, trigger: 0) { value in
                Text("never triggered \(Self.number(value))")
            } keyframes: { _ in
                LinearKeyframe(10, duration: 0.1)
            }
            KeyframeAnimator(initialValue: 1.0, trigger: runs) { value in
                Text("triggered \(Self.number(value))")
            } keyframes: { _ in
                LinearKeyframe(10, duration: 0.1)
                CubicKeyframe(4, duration: 0.1)
            }
            KeyframeAnimator(initialValue: 1.0, repeating: false) { value in
                Text("once \(Self.number(value))")
            } keyframes: { _ in
                LinearKeyframe(10, duration: 0.1)
                SpringKeyframe(6, duration: 0.1)
            }
            KeyframeAnimator(initialValue: 1.0, trigger: runs) { value in
                Text("from its start \(Self.number(value))")
            } keyframes: { start in
                LinearKeyframe(start + 3, duration: 0.1)
            }
            Text("moved")
                .keyframeAnimator(initialValue: Pose(), trigger: runs) { content, pose in
                    content.opacity(pose.opacity).offset(x: pose.x)
                } keyframes: { _ in
                    KeyframeTrack(\.x) { CubicKeyframe(90, duration: 0.1); CubicKeyframe(60, duration: 0.1) }
                    KeyframeTrack(\.opacity) { LinearKeyframe(0.5, duration: 0.1) }
                }
        }
        .padding()
        .onAppear { runs += 1 }
    }
}
