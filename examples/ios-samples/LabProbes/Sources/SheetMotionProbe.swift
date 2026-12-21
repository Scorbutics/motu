// The lab's sheet-and-alert motion probe: not a sample. Mounted with `run` (oracle/motion/run.mjs), it
// presents a sheet 0.3 s in and dismisses it 1.5 s in, then presents an alert 2.7 s in and dismisses it
// 3.9 s in, each sampled frame by frame (Motion.swift): the sheet's content and the view under it, the
// presented view controller's view, and the animations as each begins; and each, once it rests, as a tree
// of views (what each draws, and where). At rest it shows its presenter.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif
import Foundation

struct SheetMotionProbe: View {
    var run: Bool = false
    var round: Int = 0
    var onReport: (String) -> Void = { _ in }
    @State var sheet = false
    @State var alert = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            MotionMarker(id: "presenter")
            Text(run ? "Presents a sheet, then an alert" : "At rest")
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding()
        .sheet(isPresented: $sheet) {
            VStack(alignment: .leading, spacing: 12) {
                MotionMarker(id: "sheet")
                Text("Sheet")
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .padding()
        }
        .alert("Alert", isPresented: $alert) {
            Button("OK") {}
        } message: {
            Text("Presented by the probe")
        }
        .modifier(MotionReport(round: round, report: onReport))
        .onAppear {
            guard run, round == 0 else { return }
            Motion.start()
            Motion.after(0.3) { MotionSampler.shared.begin("sheet in"); sheet = true }
            Motion.after(1.4) { MotionSampler.shared.dumpPresented("sheet") }
            Motion.after(1.5) { MotionSampler.shared.begin("sheet out"); sheet = false }
            Motion.after(2.7) { MotionSampler.shared.begin("alert in"); alert = true }
            Motion.after(3.8) { MotionSampler.shared.dumpPresented("alert") }
            Motion.after(3.9) { MotionSampler.shared.begin("alert out"); alert = false }
            Motion.after(5.1) { Motion.stop() }
        }
    }
}
