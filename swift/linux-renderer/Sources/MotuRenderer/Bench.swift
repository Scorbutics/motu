import Foundation
import MotuProtocol
import MotuRaster
@_spi(Headless) import OpenSwiftUI

/// The FRAME BENCHMARK (MOTU_BENCH=<out.jsonl>): instead of serving, each scenario is stepped at 30 frames a
/// second on the renderer's clock (`renderFrame(at:)`), paced in real time as a browser's display would pace
/// it, and every frame's cost is written as a JSON line, phase by phase:
///
///   input, update, displayList   the engine's own phases (OpenSwiftUI's frame tracer)
///   raster                        the frame drawn whole on the CPU (Backend.current), the exact path's cost
///   encode, bytes                 the frame's flat binary display list, as the browser's app worker would hand it
///
/// The scenarios: a long list dragged by a finger, a navigation push and pop, springs on several shapes,
/// then every whole app of the registry with a drag and a tap. A summary (p50, p95, p99 per phase and
/// scenario) goes to standard error.
///
/// MOTU_BENCH_RECORD=<dir>: each frame's binary display list is also written there (<scenario>/<frame>.bin),
/// for the drawing spike to replay. MOTU_BENCH_ONLY=<substring>: only the scenarios whose name has it.
enum Bench {
    static let fps = 30.0

    /// One scenario: a view, how long it runs, and what happens at each frame (before it is rendered).
    struct Scenario {
        var name: String
        var seconds: Double
        var view: () throws -> AnyView
        var step: (_ frame: Int, _ time: Double, _ renderer: _HeadlessRenderer) -> Void = { _, _, _ in }
    }

    struct Line: Encodable {
        var scenario: String
        var frame: Int
        var input: Double
        var update: Double
        var displayList: Double
        var raster: Double
        var encode: Double
        var bytes: Int
        var items: Int
        var total: Double
    }

    static func run(out: String, registry: [String: MotuIsland]) -> Never {
        let env = ProcessInfo.processInfo.environment
        let record = env["MOTU_BENCH_RECORD"].flatMap { $0.isEmpty ? nil : $0 }
        let only = env["MOTU_BENCH_ONLY"].flatMap { $0.isEmpty ? nil : $0 }
        FileManager.default.createFile(atPath: out, contents: nil)
        guard let file = FileHandle(forWritingAtPath: out) else {
            Log.say("motu-bench: cannot write \(out)")
            exit(2)
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        Log.say("motu-bench: cull=\(env["MOTU_BENCH_CULL"] == "1"), \(fps) fps, backend=\(Backend.current.rawValue), device \(Device.width)x\(Device.height)@\(Device.scale)")
        var summaries: [(String, [Line])] = []
        for scenario in scenarios(registry: registry) where only.map({ scenario.name.contains($0) }) ?? true {
            let lines: [Line]
            do {
                lines = try play(scenario, record: record)
            } catch {
                Log.say("motu-bench: \(scenario.name): not run (\(error))")
                continue
            }
            for line in lines {
                file.write(try! encoder.encode(line))
                file.write(Data("\n".utf8))
            }
            summaries.append((scenario.name, lines))
            Log.say(summary(scenario.name, lines))
        }
        Log.say(summary("ALL", summaries.flatMap(\.1)))
        file.closeFile()
        exit(0)
    }

    /// Plays a scenario: one frame every 1/30 s of wall-clock time, the renderer's clock set to the frame's time.
    static func play(_ scenario: Scenario, record: String?) throws -> [Line] {
        let view = try scenario.view()
        let renderer = _HeadlessRenderer(
            rootView: onPhone(view), width: Device.width, height: Device.height, scale: Device.scale,
            safeArea: Device.safeArea, touches: true
        )
        renderer.tracesFrames = true
        // MOTU_BENCH_CULL=1: the engine leaves out what cannot show (OpenSwiftUI's cullsToBounds).
        renderer.cullsToBounds = ProcessInfo.processInfo.environment["MOTU_BENCH_CULL"] == "1"
        // A first frame unmeasured: the graph made, fonts loaded, as a lagoon's start-up (snapshots, later).
        _ = renderer.renderFrame(at: renderer.currentTime)
        _ = renderer.takeFrameTimings()
        let width = max(1, Int((Device.width * Device.scale).rounded()))
        let height = max(1, Int((Device.height * Device.scale).rounded()))
        let surface = Backend.current.surface(width: width, height: height, scale: Double(Device.scale))
        let fonts = FontSource()
        let dir = record.map { "\($0)/\(scenario.name)" }
        if let dir { try FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true) }

        let start = renderer.currentTime
        let wallStart = Date()
        let frames = Int(scenario.seconds * fps)
        var lines: [Line] = []
        lines.reserveCapacity(frames)
        for frame in 0 ..< frames {
            let t = start + Double(frame + 1) / fps
            // Paced as a display: the frame is due 1/30 s after the one before. A late frame is not waited for.
            let due = wallStart.addingTimeInterval(Double(frame + 1) / fps)
            if due.timeIntervalSinceNow > 0 { Thread.sleep(until: due) }
            // What the app posted to the main queue (a task's next step) runs between frames, as live.
            _ = RunLoop.main.run(mode: .default, before: Date())
            scenario.step(frame, t, renderer)
            let shot = renderer.renderFrame(at: t)
            let timings = renderer.takeFrameTimings()
            let encodeStart = Date()
            let bytes = shot.binaryEncoded()
            let encode = Date().timeIntervalSince(encodeStart)
            let rasterStart = Date()
            surface.fill(.rect, x: 0, y: 0, width: Double(Device.width), height: Double(Device.height),
                         shading: .solid(RGBA(red: 1, green: 1, blue: 1)), opacity: 1)
            Paint.draw(shot.items, on: surface, fonts: fonts)
            let raster = Date().timeIntervalSince(rasterStart)
            if let dir {
                FileManager.default.createFile(atPath: "\(dir)/\(String(format: "%04d", frame)).bin", contents: Data(bytes))
            }
            let input = timings.reduce(0.0) { $0 + $1.input }
            let update = timings.reduce(0.0) { $0 + $1.update }
            let displayList = timings.reduce(0.0) { $0 + $1.displayList }
            lines.append(Line(
                scenario: scenario.name, frame: frame, input: ms(input), update: ms(update), displayList: ms(displayList),
                raster: ms(raster), encode: ms(encode), bytes: bytes.count, items: shot.items.count,
                total: ms(input + update + displayList + encode + raster)
            ))
        }
        return lines
    }

    // MARK: Scenarios

    static func scenarios(registry: [String: MotuIsland]) -> [Scenario] {
        let mid = Device.width / 2
        var list: [Scenario] = []

        // A long list, dragged: three flings down, then one back up, each a finger over 0.25 s, the list left
        // to decelerate between them.
        list.append(Scenario(name: "scroll", seconds: 6, view: { AnyView(BenchList()) }, step: { frame, t, r in
            let flings: [(start: Int, from: CGFloat, to: CGFloat)] = [(5, 700, 250), (50, 700, 200), (95, 650, 250), (140, 250, 700)]
            for fling in flings {
                let k = frame - fling.start
                guard k >= 0, k <= 8 else { continue }
                let y = fling.from + (fling.to - fling.from) * CGFloat(k) / 8
                let phase: _HeadlessRenderer.TouchPhase = k == 0 ? .began : k == 8 ? .ended : .moved
                r.touch(phase, id: fling.start, at: CGPoint(x: mid, y: y), time: t)
            }
        }))

        // A navigation push at 0.3 s and a pop at 1.8 s, as the lab's navigation probe does on iOS.
        let navigation = BenchDriver()
        list.append(Scenario(name: "push-pop", seconds: 3, view: { AnyView(BenchNavigation(driver: navigation)) }, step: { frame, _, _ in
            if frame == 9 { navigation.pushed = true }
            if frame == 54 { navigation.pushed = false }
        }))

        // Springs: twelve shapes moving 200 points under the presets apps use most, there and back.
        let springs = BenchDriver()
        list.append(Scenario(name: "springs", seconds: 4, view: { AnyView(BenchSprings(driver: springs)) }, step: { frame, _, _ in
            if frame == 6 || frame == 66 { springs.moved.toggle() }
        }))

        // Every whole app of the registry: idle, a drag through its middle, a tap.
        for name in registry.keys.sorted() where registry[name]!.fillsScreen {
            let island = registry[name]!
            list.append(Scenario(name: "app:\(name)", seconds: 4, view: { try island.make(Seed([:]), { _, _ in }) }, step: { frame, t, r in
                let k = frame - 15
                if k >= 0, k <= 10 {
                    let y = 600 - 300 * CGFloat(k) / 10
                    r.touch(k == 0 ? .began : k == 10 ? .ended : .moved, id: 1, at: CGPoint(x: mid, y: y), time: t)
                }
                if frame == 75 { r.touch(.began, id: 2, at: CGPoint(x: mid, y: 300), time: t) }
                if frame == 77 { r.touch(.ended, id: 2, at: CGPoint(x: mid, y: 300), time: t) }
            }))
        }
        return list
    }

    // MARK: Summary

    static func ms(_ seconds: Double) -> Double { (seconds * 1_000_000).rounded() / 1000 }

    static func percentile(_ values: [Double], _ p: Double) -> Double {
        guard !values.isEmpty else { return 0 }
        let sorted = values.sorted()
        return sorted[min(sorted.count - 1, Int((Double(sorted.count) * p).rounded(.up)) - 1)]
    }

    static func summary(_ name: String, _ lines: [Line]) -> String {
        func row(_ label: String, _ values: [Double]) -> String {
            String(format: "%@ %.2f/%.2f/%.2f", label, percentile(values, 0.5), percentile(values, 0.95), percentile(values, 0.99))
        }
        let over = lines.filter { $0.input + $0.update + $0.displayList + $0.encode > 1000 / fps }.count
        return "motu-bench: \(name): \(lines.count) frames, ms p50/p95/p99: "
            + [row("input", lines.map(\.input)), row("update", lines.map(\.update)),
               row("displayList", lines.map(\.displayList)), row("encode", lines.map(\.encode)),
               row("raster", lines.map(\.raster)), row("total", lines.map(\.total))].joined(separator: ", ")
            + "; engine over budget: \(over); bytes p50 \(Int(percentile(lines.map { Double($0.bytes) }, 0.5)))"
    }
}

// MARK: - The benchmark's own views

/// State the benchmark sets between frames, as an app's model would.
final class BenchDriver: ObservableObject {
    @Published var pushed = false
    @Published var moved = false
}

/// 150 rows of a list in a scroll view, each a title, a subtitle and a coloured badge: a feed.
struct BenchList: View {
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                ForEach(0 ..< 150, id: \.self) { index in
                    HStack(spacing: 12) {
                        RoundedRectangle(cornerRadius: 8)
                            .fill(Color(hue: Double(index % 12) / 12, saturation: 0.6, brightness: 0.9))
                            .frame(width: 44, height: 44)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Row \(index)").font(.headline)
                            Text("A line of detail under row \(index)").font(.subheadline).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Text("\(index * 7 % 100)").font(.caption).padding(6).background(Capsule().fill(Color.gray.opacity(0.2)))
                    }
                    .padding(.horizontal)
                    .frame(height: 64)
                    Divider()
                }
            }
        }
    }
}

struct BenchNavigation: View {
    @ObservedObject var driver: BenchDriver

    var body: some View {
        NavigationStack {
            List(0 ..< 20, id: \.self) { index in
                NavigationLink("Item \(index)") { Text("Item \(index)") }
            }
            .navigationTitle("Root")
            .navigationDestination(isPresented: $driver.pushed) {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Pushed").font(.title)
                    ForEach(0 ..< 8, id: \.self) { Text("Detail line \($0)") }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .padding()
                .navigationTitle("Level")
                .navigationBarTitleDisplayMode(.inline)
            }
        }
    }
}

struct BenchSprings: View {
    @ObservedObject var driver: BenchDriver
    static let curves: [Animation] = [.default, .spring(), .bouncy, .snappy, .smooth, .easeInOut,
                                      .interactiveSpring(), .spring(duration: 0.8, bounce: 0.3), .linear, .easeIn, .easeOut, .bouncy(extraBounce: 0.2)]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(0 ..< Self.curves.count, id: \.self) { index in
                Circle()
                    .fill(Color(hue: Double(index) / 12, saturation: 0.7, brightness: 0.9))
                    .frame(width: 40, height: 40)
                    .shadow(radius: 3)
                    .offset(x: driver.moved ? 200 : 0)
                    .animation(Self.curves[index], value: driver.moved)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding()
    }
}
