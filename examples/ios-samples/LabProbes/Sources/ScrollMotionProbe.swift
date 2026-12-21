// The lab's scroll-motion probe: not a sample. A long list in a scroll view; mounted with `run`
// (oracle/motion/run.mjs), it watches each drag the script sends (Motion.swift): a slow pull past the top
// edge (the rubber band, and the bounce back), then flings at three speeds (the deceleration), each sampled
// from the finger's first move until the content rests, with the velocity the finger left.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif
import Foundation

struct ScrollMotionProbe: View {
    var run: Bool = false
    var round: Int = 0
    var onReport: (String) -> Void = { _ in }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                MotionMarker(id: "content")
                ForEach(0 ..< 150, id: \.self) { index in
                    Text("Row \(index)")
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .frame(height: 44)
                        .padding(.horizontal)
                }
            }
        }
        // A viewport shorter than the content, as a screen's: unbounded, the scroll view is as tall as its
        // rows and every drag pulls past an edge (capture 50748798611: frame and content both 6624).
        .frame(height: 600)
        .modifier(MotionReport(round: round, report: onReport))
        .onAppear {
            guard run, round == 0 else { return }
            Motion.start()
            Motion.after(0.3) { MotionSampler.shared.watchScroll(under: "content") }
        }
    }
}
