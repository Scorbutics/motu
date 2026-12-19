// The lab's phase-animator probe: not a sample. Phase animators at rest, each saying the phase it rests at,
// and some the phases they went through and the ones they asked an animation for. None goes round without a
// trigger: such an animator never rests, so no two captures of one would agree.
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

        func show(_ phase: Int) -> String {
            if shown.last != phase { shown.append(phase) }
            return "shown \(Self.line(shown)) asked \(Self.line(asked))"
        }

        static func line(_ phases: [Int]) -> String { phases.map { "\($0)" }.joined(separator: "-") }
    }

    @State private var runs = 0
    @State private var again = 0
    @State private var timed = Log()
    @State private var still = Log()
    @State private var twice = Log()

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            PhaseAnimator([1, 2, 3], trigger: 0) { phase in
                Text("never triggered \(phase)")
            } animation: { _ in .linear(duration: 0.05) }
            PhaseAnimator([1, 2, 3], trigger: runs) { phase in
                Text("triggered \(timed.show(phase))")
            } animation: { phase in
                timed.asked.append(phase)
                return .linear(duration: 0.05)
            }
            PhaseAnimator([1, 2, 3], trigger: runs) { phase in
                Text("not animated \(still.show(phase))")
            } animation: { phase in
                still.asked.append(phase)
                return nil
            }
            // Triggered again as it goes to its second phase.
            PhaseAnimator([1, 2, 3, 4], trigger: runs + again) { phase in
                Text("twice \(twice.show(phase))")
            } animation: { phase in
                twice.asked.append(phase)
                if twice.asked.count == 1 { DispatchQueue.main.async { again += 1 } }
                return .linear(duration: 0.1)
            }
            PhaseAnimator([7], trigger: runs) { phase in
                Text("one phase \(phase)")
            }
            Text("moved")
                .phaseAnimator([20.0, 60.0], trigger: runs) { content, x in
                    content.offset(x: x).opacity(x == 20 ? 0.5 : 1)
                } animation: { _ in .linear(duration: 0.05) }
        }
        .padding()
        .onAppear { runs += 1 }
    }
}
