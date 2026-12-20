// The lab's phase-animator probe: not a sample. Phase animators at rest, each saying the phase it rests at,
// the phases it went through and the ones it asked an animation for. None goes round without a trigger:
// such an animator never rests, so no two captures of one would agree.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif
import Foundation

struct PhaseAnimatorProbe: View {
    /// What the closures were called with, in order. A phase shown twice running is written once: how many
    /// times a body is asked for is no promise.
    final class Log {
        var shown: [Int] = []
        var asked: [Int] = []
        var began = Date()

        func show(_ phase: Int) -> String {
            if shown.last != phase { shown.append(phase) }
            return "shown \(Self.line(shown)) asked \(Self.line(asked))"
        }

        func ask(_ phase: Int, _ animation: Animation?) -> Animation? {
            if asked.isEmpty { began = Date() }
            asked.append(phase)
            return animation
        }

        /// Whether the phases so far took longer than springs of a tenth of a second do without their tails.
        var pace: String { Date().timeIntervalSince(began) < 0.6 ? "quick" : "slow" }

        static func line(_ phases: [Int]) -> String { phases.map { "\($0)" }.joined(separator: "-") }
    }

    /// An animator of three phases, each on its way for as long as it is told.
    struct Run: View {
        var name: String
        var trigger: Int
        var animation: Animation?
        var paced = false
        @State private var log = Log()

        var body: some View {
            PhaseAnimator([1, 2, 3], trigger: trigger) { phase in
                Text("\(name) \(log.show(phase))\(paced && phase == 1 && log.asked.count == 3 ? " " + log.pace : "")")
            } animation: { phase in
                log.ask(phase, animation)
            }
        }
    }

    @State private var runs = 0
    @State private var again = 0
    @State private var later = 0
    @State private var twice = Log()

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Run(name: "never", trigger: 0, animation: .linear(duration: 0.1))
            Run(name: "none", trigger: runs, animation: nil)
            Run(name: "0.01", trigger: runs, animation: .linear(duration: 0.01))
            Run(name: "0.03", trigger: runs, animation: .linear(duration: 0.03))
            Run(name: "0.05", trigger: runs, animation: .linear(duration: 0.05))
            Run(name: "0.07", trigger: runs, animation: .linear(duration: 0.07))
            Run(name: "0.1", trigger: runs, animation: .linear(duration: 0.1))
            Run(name: "0.2", trigger: runs, animation: .linear(duration: 0.2))
            Run(name: "bouncy", trigger: runs, animation: .spring(duration: 0.1, bounce: 0.7), paced: true)
            // Triggered again long after it came to rest.
            Run(name: "0.05 later", trigger: runs + later, animation: .linear(duration: 0.05))
            Run(name: "0.1 later", trigger: runs + later, animation: .linear(duration: 0.1))
            // Triggered again as it goes to its second phase.
            PhaseAnimator([1, 2, 3, 4], trigger: runs + again) { phase in
                Text("twice \(twice.show(phase))")
            } animation: { phase in
                if twice.asked.isEmpty { DispatchQueue.main.async { again += 1 } }
                return twice.ask(phase, .linear(duration: 0.1))
            }
            PhaseAnimator([7], trigger: runs) { phase in
                Text("one phase \(phase)")
            }
            Text("moved")
                .phaseAnimator([20.0, 60.0], trigger: runs) { content, x in
                    content.offset(x: x).opacity(x == 20 ? 0.5 : 1)
                } animation: { _ in .linear(duration: 0.1) }
            // A frame is taken once nothing has moved for a while: this moves until the rest are done.
            Text("done")
                .keyframeAnimator(initialValue: 0.0, trigger: runs) { content, x in
                    content.offset(x: x)
                } keyframes: { _ in
                    LinearKeyframe(80, duration: 1.6)
                }
        }
        .padding()
        .onAppear {
            runs += 1
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { later += 1 }
        }
    }
}
