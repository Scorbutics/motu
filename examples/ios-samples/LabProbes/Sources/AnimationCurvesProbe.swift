// The lab's animation-curves probe: not a sample. The animations apps ask for most, each moving a marker
// 200 points; mounted with `run` (oracle/motion/run.mjs), every marker is sampled each frame as they move
// together (Motion.swift), and the spring presets' own curves (Spring.value, public) are reported at fixed
// times: the numbers OpenSwiftUI's curves are checked against.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif
import Foundation

struct AnimationCurvesProbe: View {
    var run: Bool = false
    var round: Int = 0
    var onReport: (String) -> Void = { _ in }
    @State var moved = false

    static let curves: [(String, Animation)] = [
        ("default", .default),
        ("spring", .spring()),
        ("bouncy", .bouncy),
        ("snappy", .snappy),
        ("smooth", .smooth),
        ("easeInOut", .easeInOut),
        ("easeIn", .easeIn),
        ("easeOut", .easeOut),
        ("linear", .linear),
        ("interpolatingSpring170-15", .interpolatingSpring(stiffness: 170, damping: 15)),
        ("spring0.3-0.6", .spring(response: 0.3, dampingFraction: 0.6)),
        ("easeInOut0.6", .easeInOut(duration: 0.6)),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(0 ..< Self.curves.count, id: \.self) { index in
                MotionMarker(id: Self.curves[index].0)
                    .offset(x: moved ? 200 : 0)
                    .animation(Self.curves[index].1, value: moved)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding()
        .modifier(MotionReport(round: round, report: onReport))
        .onAppear {
            guard run, round == 0 else { return }
            Motion.start()
            Motion.after(0.3) {
                springs()
                MotionSampler.shared.begin("curves")
                moved = true
            }
            Motion.after(2.8) { Motion.stop() }
        }
    }

    /// The spring presets as values: each one's parameters, then its value toward 1 every 50 ms for 1.5 s.
    private func springs() {
        #if !OpenSwiftUI
        let presets: [(String, Spring)] = [
            ("Spring()", Spring()), ("smooth", .smooth), ("snappy", .snappy), ("bouncy", .bouncy),
            ("response0.55-damping0.825", Spring(response: 0.55, dampingRatio: 0.825)),
            ("response0.3-damping0.6", Spring(response: 0.3, dampingRatio: 0.6)),
            ("mass1-k170-c15", Spring(mass: 1, stiffness: 170, damping: 15)),
        ]
        for (name, spring) in presets {
            let values = (0 ... 30).map { String(format: "%.4f", spring.value(target: 1.0, time: Double($0) * 0.05)) }
            MotionSampler.shared.log("spring \(name) duration=\(spring.duration) bounce=\(spring.bounce) response=\(spring.response) damping=\(spring.dampingRatio) settling=\(spring.settlingDuration): " + values.joined(separator: " "))
        }
        #endif
    }
}
