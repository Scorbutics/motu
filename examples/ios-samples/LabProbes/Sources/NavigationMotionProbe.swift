// The lab's navigation-motion probe: not a sample. How iOS moves a stack's levels as a link pushes and as
// the pushed view is popped: UIKit's transition, sampled frame by frame (Motion.swift). Mounted with `run`
// (oracle/motion/run.mjs) it pushes 0.3 s in and pops 1.5 s in; at rest (every other capture) it stays at
// its root.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif
import Foundation

struct NavigationMotionProbe: View {
    var run: Bool = false
    var round: Int = 0
    var onReport: (String) -> Void = { _ in }
    @State var pushed = false

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 12) {
                MotionMarker(id: "root")
                NavigationLink(destination: destination, isActive: $pushed) { Text("Push") }
                Text(run ? "Pushes, then pops" : "At rest")
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .padding()
            .navigationTitle("Root")
        }
        .modifier(MotionReport(round: round, report: onReport))
        .onAppear {
            guard run, round == 0 else { return }
            Motion.start()
            Motion.after(0.3) { MotionSampler.shared.begin("push"); pushed = true }
            Motion.after(1.5) { MotionSampler.shared.begin("pop"); pushed = false }
            Motion.after(2.7) { Motion.stop() }
        }
    }

    private var destination: some View {
        VStack(alignment: .leading, spacing: 12) {
            MotionMarker(id: "pushed")
            Text("Pushed")
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding()
        .navigationTitle("Level")
        .navigationBarTitleDisplayMode(.inline)
    }
}
