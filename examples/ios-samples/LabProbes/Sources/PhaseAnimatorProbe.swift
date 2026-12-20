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
        var order: [String] = []

        func show(_ phase: Int) -> String {
            if shown.last != phase { shown.append(phase) }
            return "shown \(Self.line(shown)) asked \(Self.line(asked))"
        }

        func ask(_ phase: Int, _ animation: Animation?) -> Animation? {
            asked.append(phase)
            return animation
        }

        static func line(_ phases: [Int]) -> String { phases.map { "\($0)" }.joined(separator: "-") }
    }

    /// An animator of three phases, each on its way with the same animation.
    struct Run: View {
        var name: String
        var trigger: Int
        var animation: Animation?
        @State private var log = Log()

        var body: some View {
            PhaseAnimator([1, 2, 3], trigger: trigger) { phase in
                Text("\(name) \(log.show(phase))")
            } animation: { phase in
                log.ask(phase, animation)
            }
        }
    }

    /// Which of two animators goes on to its next phase first.
    struct Racer: View {
        var name: String
        var trigger: Int
        var animation: Animation
        var race: Log

        var body: some View {
            PhaseAnimator([1, 2], trigger: trigger) { phase in
                Text("\(name) \(phase) after \(phase == 1 ? race.order.joined(separator: ", ") : "")")
            } animation: { phase in
                if phase == 1 { race.order.append(name) }
                return animation
            }
        }
    }

    /// `withAnimation`'s own completion, as the view appears and once more later.
    struct Completion: View {
        var name: String
        var trigger: Int
        var animation: Animation
        @State private var moved = false
        @State private var completed = 0

        var body: some View {
            Text("\(name) completed \(completed)")
                .offset(x: moved ? 20 : 0)
                .onAppear { go() }
                .onChange(of: trigger) { go() }
        }

        func go() {
            withAnimation(animation) { moved.toggle() } completion: { completed += 1 }
        }
    }

    @State private var appeared = 0
    @State private var started = 0
    @State private var midway = 0
    @State private var later = 0
    @State private var race = Log()

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Group {
                Run(name: "never", trigger: 0, animation: .linear(duration: 0.1))
                Run(name: "appear none", trigger: appeared, animation: nil)
                Run(name: "appear linear", trigger: appeared, animation: .linear(duration: 0.1))
                Run(name: "appear ease", trigger: appeared, animation: .easeInOut(duration: 0.1))
                Run(name: "appear spring", trigger: appeared, animation: .spring(duration: 0.1))
                Run(name: "appear bouncy", trigger: appeared, animation: .spring(duration: 0.1, bounce: 0.7))
                Run(name: "appear default", trigger: appeared, animation: .default)
            }
            Group {
                Run(name: "start none", trigger: started, animation: nil)
                Run(name: "start linear", trigger: started, animation: .linear(duration: 0.1))
                Run(name: "start ease", trigger: started, animation: .easeInOut(duration: 0.1))
                Run(name: "start spring", trigger: started, animation: .spring(duration: 0.1))
                Run(name: "again linear", trigger: appeared + later, animation: .linear(duration: 0.1))
                // Triggered again on its way to the third phase.
                Run(name: "midway linear", trigger: started + midway, animation: .linear(duration: 0.3))
            }
            // A spring goes on ringing long after the 0.2 s it names.
            Racer(name: "spring", trigger: started, animation: .spring(duration: 0.2, bounce: 0.7), race: race)
            Racer(name: "linear", trigger: started, animation: .linear(duration: 0.45), race: race)
            Completion(name: "linear", trigger: started, animation: .linear(duration: 0.1))
            Completion(name: "spring", trigger: started, animation: .spring(duration: 0.1))
            PhaseAnimator([7], trigger: appeared) { phase in
                Text("one phase \(phase)")
            }
            Text("moved")
                .phaseAnimator([20.0, 60.0], trigger: started) { content, x in
                    content.offset(x: x).opacity(x == 20 ? 0.5 : 1)
                } animation: { _ in .linear(duration: 0.1) }
            // The clock, 100 points a second, the animations' own. A frame is taken once nothing has moved
            // for a while: this moves until the rest are done.
            Text("clock")
                .keyframeAnimator(initialValue: 0.0, trigger: appeared) { content, x in
                    content.offset(x: x)
                        .onChange(of: x >= 20) { started += 1 }
                        .onChange(of: x >= 70) { midway += 1 }
                        .onChange(of: x >= 80) { later += 1 }
                } keyframes: { _ in
                    LinearKeyframe(165, duration: 1.65)
                }
        }
        .padding()
        .onAppear { appeared += 1 }
    }
}
