// The lab's second phase-animator probe: not a sample. Animators triggered as they appear, which iOS was
// seen to leave at their second phase (PhaseAnimatorProbe): in the view from the start, triggered an update
// later, put in later, and put in while UIKit's animations are on, which the lab turns off. iOS's answer is
// not one answer: in capture 50570961671 the linear and ease animators put in later stay at their second
// phase on the iPad and go through on the iPhone. So this probe is a record, not a target: the engine, where
// all of them go through, is not to be fitted to it.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif
#if canImport(Darwin)
import UIKit
#endif
import Foundation

struct PhaseAnimatorAppearProbe: View {
    final class Log {
        var asked: [Int] = []

        func ask(_ phase: Int, _ animation: Animation) -> Animation? {
            asked.append(phase)
            return animation
        }

        func line(_ phase: Int) -> String { "at \(phase) asked " + asked.map { "\($0)" }.joined(separator: "-") }
    }

    /// An animator triggered as it appears, or an update after.
    struct Run: View {
        var name: String
        var animation: Animation
        var waits = false
        @State private var appeared = 0
        @State private var after = 0
        @State private var log = Log()

        var body: some View {
            PhaseAnimator([1, 2, 3], trigger: waits ? after : appeared) { phase in
                Text("\(name) \(log.line(phase))")
            } animation: { phase in
                log.ask(phase, animation)
            }
            .onChange(of: appeared) { after += 1 }
            .onAppear { appeared += 1 }
        }
    }

    struct Runs: View {
        var name: String

        var body: some View {
            Run(name: "\(name) linear", animation: .linear(duration: 0.1))
            Run(name: "\(name) ease", animation: .easeInOut(duration: 0.1))
            Run(name: "\(name) spring", animation: .spring(duration: 0.1))
            Run(name: "\(name) linear, an update later,", animation: .linear(duration: 0.1), waits: true)
        }
    }

    @State private var appeared = 0
    @State private var stage = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Runs(name: "first")
            if stage > 0 { Runs(name: "inserted") }
            if stage > 1 { Runs(name: "animated") }
            // The clock, 100 points a second: a frame is taken once nothing has moved for a while.
            KeyframeAnimator(initialValue: 0.0, trigger: appeared) { x in
                Text("clock").offset(x: x)
                    .onChange(of: x >= 20) { stage = 1 }
                    .onChange(of: x >= 80) { animate(true); stage = 2 }
                    .onChange(of: x >= 150) { animate(false) }
            } keyframes: { _ in
                LinearKeyframe(165, duration: 1.65)
            }
        }
        .padding()
        .onAppear { appeared += 1 }
        .onDisappear { animate(false) }
    }

    /// UIKit's animations, which the lab turns off for every probe: on for one stage, then off again.
    private func animate(_ enabled: Bool) {
        #if canImport(Darwin)
        UIView.setAnimationsEnabled(enabled)
        #endif
    }
}
