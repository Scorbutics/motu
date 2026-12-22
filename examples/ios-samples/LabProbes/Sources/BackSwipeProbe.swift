// The lab's back-swipe probe: not a sample. A stack shown pushed (its link active as it appears); mounted with
// `run` (oracle/motion/run.mjs), it samples every frame where something moved (Motion.swift) while the script
// swipes from the screen's leading edge: the interactive pop following the finger, and finishing once it
// lifts. At rest (every other capture) it shows the pushed level.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif
import Foundation

struct BackSwipeProbe: View {
    var run: Bool = false
    var round: Int = 0
    var onReport: (String) -> Void = { _ in }
    // Pushed once it appears: a link active as it appears does not push (capture 50755749498's probe
    // showed its root, and the swipe moved nothing).
    @State var pushed = false

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 12) {
                MotionMarker(id: "root")
                NavigationLink(destination: destination, isActive: $pushed) { Text("Push") }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .padding()
            .navigationTitle("Root")
        }
        // A height of its own: the lab sizes an island to fit, and a stack that only fills what it is given
        // is a few points high there; a finger lower down is outside it (capture 50799040697: idb's touches
        // landed on the lab's stage, never on the navigation controller).
        .frame(height: 700)
        .modifier(MotionReport(round: round, report: onReport))
        // Popped by a swipe, pushed again a second later (without animation): the next swipe has a level to
        // pop (oracle/motion/edge runs several, to find where a lifted finger starts to pop).
        .onChange(of: pushed) { _, now in
            guard run, round == 0, !now else { return }
            Motion.after(1.0) {
                var instantly = Transaction()
                instantly.disablesAnimations = true
                withTransaction(instantly) { pushed = true }
            }
        }
        .onAppear {
            guard round == 0 else { return }
            var instantly = Transaction()
            instantly.disablesAnimations = true
            withTransaction(instantly) { pushed = true }
            guard run else { return }
            Motion.start()
            Motion.after(1.0) { MotionSampler.shared.begin("swipe", changesOnly: true) }
        }
    }

    private var destination: some View {
        VStack(alignment: .leading, spacing: 12) {
            MotionMarker(id: "pushed")
            Text("Swipe from the leading edge")
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding()
        .navigationTitle("Level")
        .navigationBarTitleDisplayMode(.inline)
    }
}
