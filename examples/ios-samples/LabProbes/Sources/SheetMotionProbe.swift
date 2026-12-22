// The lab's presentation motion probe: not a sample. Mounted with `run` (oracle/motion/run.mjs), it
// presents and dismisses, 1.2 s apart, a sheet (0.3 s in), an alert (2.7 s), a full-screen cover (5.1 s), a
// confirmation dialog (7.5 s) and a popover (9.9 s), each sampled frame by frame (Motion.swift): the
// presented content and the view under it, the presented view controller's view, and the animations as each
// begins; and each, once it rests, as a tree of views (what each draws, and where) with the views it is in.
// At rest it shows its presenter.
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
    @State var cover = false
    @State var dialog = false
    @State var popover = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            MotionMarker(id: "presenter")
            Text(run ? "Presents a sheet, then an alert" : "At rest")
                .popover(isPresented: $popover) {
                    VStack(alignment: .leading, spacing: 12) {
                        MotionMarker(id: "popover")
                        Text("Popover")
                    }
                    .padding()
                }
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
        .fullScreenCover(isPresented: $cover) {
            VStack(alignment: .leading, spacing: 12) {
                MotionMarker(id: "cover")
                Text("Cover")
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .padding()
        }
        .confirmationDialog("Dialog", isPresented: $dialog, titleVisibility: .visible) {
            Button("First") {}
            Button("Delete", role: .destructive) {}
            Button("Cancel", role: .cancel) {}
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
            Motion.after(5.1) { MotionSampler.shared.begin("cover in"); cover = true }
            Motion.after(6.2) { MotionSampler.shared.dumpPresented("cover") }
            Motion.after(6.3) { MotionSampler.shared.begin("cover out"); cover = false }
            Motion.after(7.5) { MotionSampler.shared.begin("dialog in"); dialog = true }
            Motion.after(8.6) { MotionSampler.shared.dumpPresented("dialog") }
            Motion.after(8.7) { MotionSampler.shared.begin("dialog out"); dialog = false }
            Motion.after(9.9) { MotionSampler.shared.begin("popover in"); popover = true }
            Motion.after(11.0) { MotionSampler.shared.dumpPresented("popover") }
            Motion.after(11.1) { MotionSampler.shared.begin("popover out"); popover = false }
            Motion.after(12.3) { Motion.stop() }
        }
    }
}
