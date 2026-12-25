import Foundation
import MotuProtocol
import MotuRaster
#if canImport(MotuSkia)
import MotuSkia
#endif
@_spi(Headless) import OpenSwiftUI

/// A page using the app LIVE (NRP `stream`): the renderer pushes frames as they happen, at the
/// display's rate while something moves, and goes quiet when nothing does.
///
/// Each frame is the engine's next one (the clock moved by the time that passed, nothing settled),
/// drawn by Skia on its own (`SkiaSurface.Mode.native`): the drawing measured against the oracle
/// (`draw`) is for settled frames, the evidence; live, smoothness counts for more than the last pixel
/// of a corner. Only what changed is drawn again and sent: `MOTF`, a u32 (big-endian) JSON length, the
/// JSON, a PNG of a rectangle, as the Android renderer sends it, one per band of the screen the change
/// crosses. The page acknowledges each; no more than `window` frames' worth are in flight.
///
/// Where the time goes: the engine (the main thread) makes frame N+1 while a worker draws and encodes
/// frame N, its bands at once, one core each, every band drawing its rows of the one picture.
final class LiveStream {
    let conn: Int
    let key: String
    let peer: Peer
    let window: Int
    /// The display's rate: a frame at most this often.
    static let interval = 1.0 / 60
    /// Device rows a band has: what one core draws and encodes.
    static let bandRows = 256

    // The main thread's: the clock and what the last frame handed to the worker drew.
    /// When the last frame was rendered (the engine's clock moves by the time since).
    private var rendered = Date()
    /// When the next frame is due; while still, when to look again for what the app posted.
    private var due = Date()
    private var still = false
    /// When a frame was last drawn: the stream is still once nothing moved for `quiet` seconds.
    private var moved = Date()
    static let quiet = 0.2
    private var forced = true
    /// A frame is wanted though the engine may not ask for one (input acted).
    private var woken = true
    private var ticks = 0
    private var items: [_HeadlessSnapshot.Item] = []
    private var reaches: [CGRect] = []
    private var size = (width: 0, height: 0)
    /// The finger: where it went down (device pixels) and when.
    var pointerDown: (x: Double, y: Double, at: Date)?

    // Shared with the worker, under `lock`.
    private let lock = NSLock()
    private var frame = 0
    /// A tick's last frame number, while the page has not acknowledged it, and when it was sent.
    private var inFlight: [Int: Date] = [:]
    /// Ticks handed to the worker and not sent yet.
    private var queued = 0
    private var timings = Timings()

    // The worker's.
    private let worker = DispatchQueue(label: "motu.live.paint", qos: .userInteractive)
    private var bands: [Band] = []
    /// The picture the bands draw rows of (nil without Skia).
    #if canImport(MotuSkia)
    private var picture: SkiaSurface?
    #endif

    init(conn: Int, key: String, peer: Peer, window: Int) {
        self.conn = conn
        self.key = key
        self.peer = peer
        self.window = max(1, min(window, 16))
    }

    func ack(_ frame: Int) {
        lock.lock()
        inFlight[frame] = nil
        lock.unlock()
    }

    /// Something changed outside the clock: a frame now, drawn whole when `whole` (a stream starting, a
    /// view made again), else where it changed (input).
    func forceFrame(whole: Bool = true) {
        if whole { forced = true }
        woken = true
        still = false
        due = Date()
    }

    /// Seconds until the next tick.
    var wait: Double { max(0, due.timeIntervalSinceNow) }

    /// One tick: a frame when the engine has one to show and there is room for it.
    func tick(_ renderer: Renderer) {
        let now = Date()
        guard let slot = renderer.slots[key], let engine = slot.screen?.renderer ?? slot.renderer else { return }
        let wants = engine.nextFrameIn
        if !forced, !woken, wants == nil || wants! > Self.interval {
            // Nothing to draw now. What the app posts to the main queue (a task's next step, after its
            // `Task.sleep`) can come at any moment: looked for again soon while things were moving, a
            // display interval later once still.
            let moving = now.timeIntervalSince(moved) < Self.quiet
            due = now.addingTimeInterval(moving ? 0.003 : wants.map { min(max($0, Self.interval), 0.25) } ?? Self.interval)
            if !moving, !still {
                still = true
                // After the frames the worker still has: the page reads its islands once they are drawn.
                worker.async { [self] in
                    peer.send(["type": "stream", "state": "still"])
                    lock.lock()
                    timings.report(key)
                    lock.unlock()
                }
            }
            return
        }
        lock.lock()
        // A page that stopped acknowledging (a tab in the background) is not written to: frames older
        // than a few seconds are taken as lost, so it picks up when it comes back.
        inFlight = inFlight.filter { now.timeIntervalSince($0.value) < 3 }
        let room = queued < 2 && inFlight.count + queued < window
        lock.unlock()
        guard room else {
            due = now.addingTimeInterval(0.002)
            return
        }
        // The engine's clock moves by the time since the last frame while things move; coming out of
        // stillness (a tap, a task's next step), by one display interval, as a display link's first frame.
        let resumed = now.timeIntervalSince(moved) >= Self.quiet
        still = false
        woken = false
        moved = now
        let started = Date()
        let elapsed = resumed ? Self.interval : min(max(started.timeIntervalSince(rendered), 0), 0.25)
        rendered = started
        // On the display's beat: the next frame an interval after this one was due, so a late wake-up
        // does not push every frame after it; a beat missed altogether starts again from now.
        let next = due.addingTimeInterval(Self.interval)
        due = next > started ? next : started.addingTimeInterval(Self.interval)
        let shot = slot.screen.map { $0.render(live: elapsed) } ?? slot.render(live: elapsed)
        let laidOut = Date()
        let width = max(1, renderer.px(shot.size.width)), height = max(1, renderer.px(shot.size.height))
        if size != (width, height) {
            size = (width, height)
            forced = true
        }
        let reaches = shot.items.map { Self.reach($0, scale: Device.scale) }
        let full = forced
        forced = false
        let rect = full ? CGRect(x: 0, y: 0, width: width, height: height)
            : Self.damage(from: (items, self.reaches), to: (shot.items, reaches), width: width, height: height)
        items = shot.items
        self.reaches = reaches
        let engineMs = laidOut.timeIntervalSince(started), damageMs = Date().timeIntervalSince(laidOut)
        guard let rect else {
            // Nothing drawn moved: nothing to send.
            lock.lock()
            timings.add(engine: engineMs, damage: damageMs, paint: 0, sent: false)
            lock.unlock()
            return
        }
        ticks += 1
        let job = Job(
            tick: ticks, items: shot.items, reaches: reaches, width: width, height: height, damage: rect, full: full,
            animating: engine.nextFrameIn != nil, engine: engineMs, damageMs: damageMs, handed: Date()
        )
        lock.lock()
        queued += 1
        lock.unlock()
        worker.async { [self] in paint(job) }
    }

    /// What a tick hands the worker.
    private struct Job {
        let tick: Int
        let items: [_HeadlessSnapshot.Item]
        let reaches: [CGRect]
        let width: Int
        let height: Int
        /// Device pixels; the whole picture when `full`.
        let damage: CGRect
        let full: Bool
        let animating: Bool
        let engine: Double
        let damageMs: Double
        let handed: Date
    }

    /// Rows of the picture, drawn and encoded on a core of their own, with fonts of their own. The
    /// picture keeps what was last drawn.
    private final class Band {
        let y: Int
        let rows: Int
        let surface: any Surface
        let fonts = FontSource()

        init(y: Int, rows: Int, surface: any Surface) {
            self.y = y
            self.rows = rows
            self.surface = surface
        }
    }

    /// On the worker: the bands the damage crosses, drawn and encoded at once, then sent in order.
    private func paint(_ job: Job) {
        let start = Date()
        if bands.first?.surface.width != job.width || bands.first?.surface.height != job.height {
            #if canImport(MotuSkia)
            picture = Self.picture(width: job.width, height: job.height)
            bands = Self.bands(of: picture, width: job.width, height: job.height)
            #else
            bands = Self.bands(width: job.width, height: job.height)
            #endif
        }
        // A bar that blurs what is under it reads pixels other bands draw: the damage is drawn at once,
        // and the bands only encode it.
        let whole = zip(job.items, job.reaches).contains { $0.0.kind == .backdrop && $0.1.intersects(job.damage) }
        #if canImport(MotuSkia)
        if whole, let picture, let fonts = bands.first?.fonts {
            let d = job.damage
            let items = zip(job.items, job.reaches).filter { $0.1.intersects(d) }.map(\.0)
            picture.redraw(x: Int(d.minX), y: Int(d.minY), width: Int(d.width), height: Int(d.height)) {
                Paint.draw(items, on: picture, fonts: fonts)
            }
        }
        #endif
        let touched = bands.filter { band in
            job.damage.intersects(CGRect(x: 0, y: band.y, width: job.width, height: band.rows))
        }
        var pngs = [[UInt8]?](repeating: nil, count: touched.count)
        var rects = [CGRect](repeating: .zero, count: touched.count)
        pngs.withUnsafeMutableBufferPointer { out in
            rects.withUnsafeMutableBufferPointer { at in
                let (out, at) = (out, at)
                DispatchQueue.concurrentPerform(iterations: touched.count) { i in
                    let band = touched[i]
                    let rows = CGRect(x: 0, y: band.y, width: job.width, height: band.rows)
                    // Across the damage, down the band's rows: Skia antialiases a row next to a clip's
                    // edge a little differently, so the only edges across are the bands' own seams,
                    // where every frame has them. A frame redrawn is then the frame drawn whole.
                    let area = CGRect(x: job.damage.minX, y: rows.minY, width: job.damage.width, height: rows.height)
                    let drawn = Self.draw(job, in: area, on: band, isDrawn: whole)
                    at[i] = drawn?.rect ?? .zero
                    out[i] = drawn?.png
                }
            }
        }
        let painted = Date()
        let ms = { (v: Double) in (v * 10_000).rounded() / 10 }
        var sent = false
        for (i, png) in pngs.enumerated() {
            guard let png else { continue }
            let r = rects[i]
            lock.lock()
            frame += 1
            let number = frame
            lock.unlock()
            let meta: [String: Any] = [
                "frame": number, "tick": job.tick,
                "x": Int(r.minX), "y": Int(r.minY), "w": Int(r.width), "h": Int(r.height),
                "width": job.width, "height": job.height, "full": job.full && !sent,
                "animating": job.animating, "keyboard": false,
                "timing": [
                    "engine": ms(job.engine), "damage": ms(job.damageMs),
                    "queue": ms(start.timeIntervalSince(job.handed)), "paint": ms(painted.timeIntervalSince(start)),
                ],
            ]
            let json = Array((try? JSONSerialization.data(withJSONObject: meta)) ?? Data())
            var bytes: [UInt8] = [0x4D, 0x4F, 0x54, 0x46]
            bytes.reserveCapacity(8 + json.count + png.count)
            let n = UInt32(json.count)
            bytes += [UInt8(n >> 24), UInt8(n >> 16 & 0xFF), UInt8(n >> 8 & 0xFF), UInt8(n & 0xFF)]
            bytes += json
            bytes += png
            peer.send(binary: bytes)
            sent = true
            if i == pngs.count - 1 || pngs[(i + 1)...].allSatisfy({ $0 == nil }) {
                lock.lock()
                inFlight[number] = Date()
                lock.unlock()
            }
        }
        lock.lock()
        queued -= 1
        timings.add(engine: job.engine, damage: job.damageMs, paint: painted.timeIntervalSince(start), sent: sent)
        lock.unlock()
    }

    #if canImport(MotuSkia)
    private static func picture(width: Int, height: Int) -> SkiaSurface? {
        guard Backend.current == .skia else { return nil }
        return SkiaSurface(width: width, height: height, scale: Double(Device.scale), mode: .native, typefaces: Typefaces())
    }

    private static func bands(of picture: SkiaSurface?, width: Int, height: Int) -> [Band] {
        if let picture {
            let made = stride(from: 0, to: height, by: bandRows).compactMap { y -> Band? in
                let rows = min(bandRows, height - y)
                return picture.rows(y: y, height: rows).map { Band(y: y, rows: rows, surface: $0) }
            }
            if made.count == (height + bandRows - 1) / bandRows { return made }
        }
        return bands(width: width, height: height)
    }
    #endif

    private static func bands(width: Int, height: Int) -> [Band] {
        // MotuRaster (a build without Skia): one band, the whole picture drawn each time.
        return [Band(y: 0, rows: height, surface: Backend.current.surface(width: width, height: height, scale: Double(Device.scale)))]
    }

    /// The band's part of the damage (`area`, device pixels of the whole picture) drawn again: what
    /// reaches it, in order, over it made white. Its PNG, and where it goes.
    /// `isDrawn`: the picture has it already.
    private static func draw(_ job: Job, in area: CGRect, on band: Band, isDrawn: Bool) -> (png: [UInt8], rect: CGRect)? {
        let (x, y, w, h) = (Int(area.minX), Int(area.minY), Int(area.width), Int(area.height))
        guard w > 0, h > 0 else { return nil }
        let items = zip(job.items, job.reaches).filter { $0.1.intersects(area) }.map(\.0)
        #if canImport(MotuSkia)
        if let skia = band.surface as? SkiaSurface {
            if !isDrawn {
                skia.redraw(x: x, y: y, width: w, height: h) {
                    Paint.draw(items, on: skia, fonts: band.fonts)
                }
            }
            return skia.livePNG(x: x, y: y, width: w, height: h).map { ($0, area) }
        }
        #endif
        let canvas = Backend.current.surface(width: job.width, height: job.height, scale: Double(Device.scale))
        Paint.draw(job.items, on: canvas, fonts: band.fonts)
        return ([UInt8](canvas.png()), CGRect(x: 0, y: 0, width: job.width, height: job.height))
    }

    /// Where two frames' drawings differ (device pixels, whole ones, inside the picture): what an item
    /// that changed, came or went reaches, before and after. Items are compared in drawing order, so
    /// one that moved up or down the order counts as changed. Nil when they draw the same.
    static func damage(
        from old: ([_HeadlessSnapshot.Item], [CGRect]), to new: ([_HeadlessSnapshot.Item], [CGRect]), width: Int, height: Int
    ) -> CGRect? {
        var box = CGRect.null
        for i in 0..<max(old.0.count, new.0.count) {
            let a = i < old.0.count ? old.0[i] : nil, b = i < new.0.count ? new.0[i] : nil
            if a == b { continue }
            if a != nil { box = box.union(old.1[i]) }
            if b != nil { box = box.union(new.1[i]) }
        }
        guard !box.isNull else { return nil }
        // What changes under a bar that blurs it changes all the bar shows.
        for (item, reach) in zip(new.0, new.1) where item.kind == .backdrop && reach.intersects(box) { box = box.union(reach) }
        let x0 = max(0, Int(box.minX.rounded(.down))), y0 = max(0, Int(box.minY.rounded(.down)))
        let x1 = min(width, Int(box.maxX.rounded(.up))), y1 = min(height, Int(box.maxY.rounded(.up)))
        return x1 > x0 && y1 > y0 ? CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0) : nil
    }

    /// Every device pixel an item may touch, generously: its frame and its path's bounds, text's glyphs
    /// past its line (half a line on every side), its shadow as far as the blur spreads, two pixels more
    /// for antialiased edges.
    static func reach(_ item: _HeadlessSnapshot.Item, scale: CGFloat) -> CGRect {
        var r = item.rect
        if let svg = item.path { r = r.union(pathBounds(svg)) }
        if item.kind == .text { r = r.insetBy(dx: -r.height / 2, dy: -r.height / 2) }
        if let shadow = item.shadow {
            let spread = 3 * shadow.radius
            let moved = r.offsetBy(dx: shadow.offset.first ?? 0, dy: shadow.offset.dropFirst().first ?? 0)
            r = r.union(moved.insetBy(dx: -spread, dy: -spread))
        }
        if let projection = item.projection {
            let corners = [(r.minX, r.minY), (r.maxX, r.minY), (r.minX, r.maxY), (r.maxX, r.maxY)].map { projection(CGPoint(x: $0.0, y: $0.1)) }
            let x = corners.map(\.x), y = corners.map(\.y)
            r = CGRect(x: x.min()!, y: y.min()!, width: x.max()! - x.min()!, height: y.max()! - y.min()!)
        }
        if let blur = item.blur { r = r.insetBy(dx: -3 * blur.radius, dy: -3 * blur.radius) }
        return CGRect(x: r.minX * scale, y: r.minY * scale, width: r.width * scale, height: r.height * scale)
            .insetBy(dx: -2, dy: -2)
    }

    /// Paths' bounds by their data (the main thread's).
    private static var bounds: [String: CGRect] = [:]

    private static func pathBounds(_ svg: String) -> CGRect {
        if let b = bounds[svg] { return b }
        if bounds.count > 4096 { bounds = [:] }
        let v = VectorPath(svg: svg, scale: 1).bounds
        let b = CGRect(x: v.x, y: v.y, width: v.width, height: v.height)
        bounds[svg] = b
        return b
    }

    /// What the frames cost, summed until the stream goes still: logged then, for whoever measures.
    private struct Timings {
        var frames = 0, sent = 0
        var engine = 0.0, damage = 0.0, paint = 0.0, worst = 0.0
        var first: Date?

        mutating func add(engine e: Double, damage d: Double, paint p: Double, sent s: Bool) {
            first = first ?? Date()
            frames += 1
            if s { sent += 1 }
            engine += e; damage += d; paint += p
            worst = max(worst, e + d + p)
        }

        mutating func report(_ key: String) {
            guard frames > 0, let first else { return }
            let n = Double(frames), ms = { (v: Double) in String(format: "%.1f", v / n * 1000) }
            let span = Date().timeIntervalSince(first)
            Log.say("motu-linux: live \(key): \(sent) frames sent of \(frames) rendered in \(String(format: "%.2f", span)) s; per frame engine \(ms(engine)) damage \(ms(damage)) paint (bands at once) \(ms(paint)) ms, worst \(String(format: "%.1f", worst * 1000)) ms")
            self = Timings()
        }
    }
}

extension Renderer {
    var isStreaming: Bool { live != nil }

    /// How long the main loop may wait for a request: until the live stream's next tick, or for as long
    /// as it takes when nothing streams.
    func liveWait() -> Double? { live?.wait }

    func liveTick() { live?.tick(self) }

    /// NRP `stream`: `on` starts pushing this connection's frames (one live page per renderer: another
    /// is told it is busy), off stops.
    func stream(_ msg: Nrp.Message, conn: Int, key: String, seq: Int, peer: Peer) throws -> Nrp.Message {
        let name = msg["slot"] as? String ?? ""
        guard msg["on"] as? Bool ?? false else {
            if live?.conn == conn { stopStream() }
            return ["type": "settled", "seq": seq, "slot": name, "stream": false]
        }
        if let live, live.conn != conn {
            throw Contradicted("busy: another page is using the live phone of this renderer")
        }
        guard slots[key] != nil else { throw Contradicted("stream for '\(name)', which is not mounted") }
        // The screen the island is placed on streams whole: what the page's canvas covers.
        let stream = LiveStream(conn: conn, key: key, peer: peer, window: msg["window"] as? Int ?? 4)
        live = stream
        stream.forceFrame()
        Log.say("motu-linux: live stream on for \(key) (window \(stream.window))")
        return ["type": "settled", "seq": seq, "slot": name, "stream": true]
    }

    func stopStream() {
        guard let live else { return }
        Log.say("motu-linux: live stream off for \(live.key)")
        self.live = nil
    }

    /// The finger, live. On the app (a slot made to take touches): each phase a touch on the app's
    /// gestures, as the device's touch screen sends it, a drag and a swipe included. On an island: a press
    /// and release in about the same place is a tap on what lies under it, the node's own action as a tap
    /// names it, and drags move nothing.
    func pointer(_ msg: Nrp.Message, slot: Slot, live: LiveStream) throws {
        let phase = msg["phase"] as? String ?? ""
        let streamed = slots[live.key] ?? slot
        if streamed.touches, let engine = streamed.renderer {
            touch(msg, phase: phase, engine: engine)
            live.forceFrame(whole: false)
            return
        }
        let point = (x: msg["x"] as? Double ?? Double(msg["x"] as? Int ?? 0), y: msg["y"] as? Double ?? Double(msg["y"] as? Int ?? 0))
        switch phase {
        case "down":
            live.pointerDown = (point.x, point.y, Date())
        case "up":
            guard let down = live.pointerDown else { return }
            live.pointerDown = nil
            let slop = 10 * Double(Device.scale)
            guard abs(point.x - down.x) <= slop, abs(point.y - down.y) <= slop else { return }
            let streamed = slots[live.key] ?? slot
            let engine = streamed.screen?.renderer ?? streamed.renderer
            guard let engine else { return }
            let at = CGPoint(x: point.x / Double(Device.scale), y: point.y / Double(Device.scale) - (streamed.screen == nil ? streamed.liveOffset : 0))
            // The innermost node with an action under the finger.
            let hit = engine.accessibilityNodes().filter { node in
                guard node.actionable, let f = node.frame else { return false }
                return CGRect(x: f[0], y: f[1], width: f[2], height: f[3]).contains(at)
            }.min { a, b in (a.frame![2] * a.frame![3]) < (b.frame![2] * b.frame![3]) }
            if let hit, !hit.traits.contains("notEnabled") {
                _ = engine.performAccessibilityAction(on: hit.id)
                live.forceFrame(whole: false)
            }
        default:
            break
        }
    }

    /// One phase of the finger as touches on the engine: `down` and `up` (and `cancel`) carry the finger,
    /// `move` every finger that moved (`pointers`). Device pixels on the page, points in the view.
    private func touch(_ msg: Nrp.Message, phase: String, engine: _HeadlessRenderer) {
        func number(_ v: Any?) -> Double { v as? Double ?? Double(v as? Int ?? 0) }
        func at(_ m: [String: Any]) -> CGPoint {
            CGPoint(x: number(m["x"]) / Double(Device.scale), y: number(m["y"]) / Double(Device.scale))
        }
        if phase == "scroll" { return wheel(msg, at: at(msg), engine: engine) }
        let fingers: [[String: Any]] = phase == "move" ? (msg["pointers"] as? [[String: Any]] ?? []) : [msg]
        let touchPhase: _HeadlessRenderer.TouchPhase
        switch phase {
        case "down": touchPhase = .began
        case "move": touchPhase = .moved
        case "up": touchPhase = .ended
        case "cancel": touchPhase = .cancelled
        default: return
        }
        for finger in fingers {
            engine.touch(touchPhase, id: finger["id"] as? Int ?? 0, at: at(finger))
        }
    }

    /// How far a turn of the wheel (one notch: `vscroll` or `hscroll` 1) moves the content, in points.
    static let pointsPerNotch: CGFloat = 50

    /// The mouse wheel as an iPhone has it: a finger that drags the content under the pointer by the
    /// wheel's turn, then holds still before it lifts (the content moves, no fling).
    private func wheel(_ msg: Nrp.Message, at point: CGPoint, engine: _HeadlessRenderer) {
        func number(_ v: Any?) -> CGFloat { CGFloat(v as? Double ?? Double(v as? Int ?? 0)) }
        let by = CGSize(width: -number(msg["hscroll"]) * Self.pointsPerNotch, height: number(msg["vscroll"]) * Self.pointsPerNotch)
        guard by != .zero else { return }
        // A finger of its own, in the recent past: down, the turn in four steps, held, lifted now.
        let id = 1_000_000
        let now = engine.currentTime
        var t = now - 0.4
        engine.touch(.began, id: id, at: point, time: t)
        for step in 1 ... 4 {
            t += 0.05
            let f = CGFloat(step) / 4
            engine.touch(.moved, id: id, at: CGPoint(x: point.x + by.width * f, y: point.y + by.height * f), time: t)
        }
        let end = CGPoint(x: point.x + by.width, y: point.y + by.height)
        engine.touch(.moved, id: id, at: end, time: now - 0.05)
        engine.touch(.ended, id: id, at: end, time: now)
    }
}
