package dev.motu.android

import java.io.ByteArrayOutputStream
import java.util.Arrays
import java.util.zip.CRC32
import java.util.zip.Deflater
import org.json.JSONObject

/**
 * Live frames PUSHED to a socket client (NRP `stream`), instead of one per `tick` it asks for: over a
 * network every asked-for frame also waits a round trip, so the frame rate fell with the distance. The
 * renderer ticks by itself while the screen moves, and sends what changed since the last frame it sent.
 *
 * A frame is ONE binary message: `MOTF`, a u32 (big-endian) length, that many bytes of JSON — `frame`,
 * the changed rectangle `x y w h`, the surface's `width height`, `animating`, `keyboard`, `wakeInMs`,
 * `full` — then a PNG of the rectangle alone (RGB, Sub filter, fastest deflate: ~1 ms for a ripple, a
 * few for a whole screen, where the general encoder took ~40). The page draws it over what it holds.
 * A live view, never evidence: settled frames keep their full PNG.
 *
 * Flow control: the client acknowledges each frame (`ack {frame}`); at most [inFlightCap] are
 * unacknowledged, so a slow link gets fewer, fresher frames rather than a backlog. The cap is the page's
 * [window], widened to cover the link's round trip at the frame rate — measured as its MINIMUM over the
 * last few seconds, which is the distance and not the queue: a far renderer (a tunnel through a host)
 * still streams at the frame rate, and a link that queues does not earn itself a longer queue.
 */
class LiveStream(val conn: Client, var window: Int, maxFps: Int) {
    val frameNs = 1_000_000_000L / maxFps.coerceIn(1, 120)
    var sent = 0
        private set
    /** Frames ticked (sent or not: one that changed nothing is not sent). */
    var ticks = 0
    var acked = 0
    /** Frames in a row with nothing moving: the stream rests after a few, until something changes. */
    var still = 0
    var lastTickNs = 0L
    /** When this page last touched or typed (or turned the stream on). */
    var lastInputNs = System.nanoTime()
    /** When the app has a task due (wall clock, ns): the stream ticks then, as the page's wake did. */
    var wakeAtNs: Long? = null
    /** The surface the last frame came from: a new one (rotated, resized) is sent whole. */
    var lastSurface: LiveSurface? = null
    private var prev: IntArray? = null
    private var prevW = 0
    private var prevH = 0

    val inFlight get() = sent - acked

    private val sentAt = HashMap<Int, Long>()
    private var minRttNs = Long.MAX_VALUE
    private var minRttSince = 0L

    /** A frame arrived: room for the next, and a round trip measured. */
    fun ack(frame: Int, now: Long = System.nanoTime()) {
        sentAt.remove(frame)?.let { at ->
            if (now - minRttSince > RTT_WINDOW_NS) { minRttNs = Long.MAX_VALUE; minRttSince = now }
            minRttNs = minOf(minRttNs, now - at)
        }
        sentAt.keys.removeAll { it <= frame }
        acked = maxOf(acked, frame)
    }

    /** The link's shortest recent round trip, in ms (null before one was measured). */
    val rttMs get() = minRttNs.takeIf { it != Long.MAX_VALUE }?.let { it / 1_000_000 }

    val inFlightCap: Int get() {
        val rtt = minRttNs.takeIf { it != Long.MAX_VALUE } ?: return window
        return maxOf(window, minOf(MAX_IN_FLIGHT, (rtt / frameNs).toInt() + 2))
    }

    /** The next frame is sent whole (a new client, a new surface). */
    fun reset() { prev = null }

    /**
     * The message for [pixels] (ARGB ints, opaque), or null when nothing changed since the last frame
     * sent. [meta] is completed with the frame number and the rectangle.
     */
    fun encode(pixels: IntArray, w: Int, h: Int, meta: JSONObject): ByteArray? {
        val before = prev?.takeIf { prevW == w && prevH == h && it.size >= w * h }
        var x0 = 0; var y0 = 0; var x1 = w; var y1 = h
        if (before != null) {
            var top = -1; var bottom = -1; var left = w; var right = -1
            for (y in 0 until h) {
                val o = y * w
                val first = Arrays.mismatch(pixels, o, o + w, before, o, o + w)
                if (first < 0) continue
                if (top < 0) top = y
                bottom = y
                if (first < left) left = first
                var last = w - 1
                while (last > right && pixels[o + last] == before[o + last]) last--
                if (last > right) right = last
            }
            if (top < 0) return null
            x0 = left; y0 = top; x1 = right + 1; y1 = bottom + 1
        }
        val png = png(pixels, w, x0, y0, x1 - x0, y1 - y0)
        if (before == null || prev!!.size != w * h) prev = IntArray(w * h)
        System.arraycopy(pixels, 0, prev!!, 0, w * h)
        prevW = w; prevH = h
        sent++
        sentAt[sent] = System.nanoTime()
        meta.put("frame", sent).put("x", x0).put("y", y0).put("w", x1 - x0).put("h", y1 - y0)
            .put("width", w).put("height", h).put("full", before == null).put("ticks", ticks)
        val json = meta.toString().toByteArray(Charsets.UTF_8)
        val out = ByteArrayOutputStream(16 + json.size + png.size)
        out.write(MAGIC)
        out.write(be32(json.size))
        out.write(json)
        out.write(png)
        return out.toByteArray()
    }

    private val deflater = Deflater(Deflater.BEST_SPEED)
    private var rows = ByteArray(0)

    /** The rectangle as an RGB PNG: each row Sub-filtered (flat UI compresses to nearly nothing). */
    private fun png(px: IntArray, stride: Int, x: Int, y: Int, w: Int, h: Int): ByteArray {
        val rowLen = 1 + w * 3
        if (rows.size < rowLen * h) rows = ByteArray(rowLen * h)
        var o = 0
        for (r in 0 until h) {
            rows[o++] = 1 // Sub
            var pr = 0; var pg = 0; var pb = 0
            val base = (y + r) * stride + x
            for (c in 0 until w) {
                val p = px[base + c]
                val rr = (p shr 16) and 0xff; val gg = (p shr 8) and 0xff; val bb = p and 0xff
                rows[o++] = (rr - pr).toByte(); rows[o++] = (gg - pg).toByte(); rows[o++] = (bb - pb).toByte()
                pr = rr; pg = gg; pb = bb
            }
        }
        deflater.reset()
        deflater.setInput(rows, 0, o)
        deflater.finish()
        val idat = ByteArrayOutputStream(o / 8 + 64)
        val buf = ByteArray(64 * 1024)
        while (!deflater.finished()) { val n = deflater.deflate(buf); idat.write(buf, 0, n) }
        val out = ByteArrayOutputStream(idat.size() + 64)
        out.write(SIGNATURE)
        chunk(out, "IHDR", be32(w) + be32(h) + byteArrayOf(8, 2, 0, 0, 0)) // 8-bit RGB
        chunk(out, "IDAT", idat.toByteArray())
        chunk(out, "IEND", ByteArray(0))
        return out.toByteArray()
    }

    private fun chunk(out: ByteArrayOutputStream, type: String, data: ByteArray) {
        val t = type.toByteArray(Charsets.US_ASCII)
        out.write(be32(data.size)); out.write(t); out.write(data)
        val crc = CRC32().apply { update(t); update(data) }
        out.write(be32(crc.value.toInt()))
    }

    companion object {
        const val MAX_IN_FLIGHT = 32
        const val RTT_WINDOW_NS = 5_000_000_000L
        private val MAGIC = "MOTF".toByteArray(Charsets.US_ASCII)
        private val SIGNATURE = byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10)
        private fun be32(v: Int) = byteArrayOf((v ushr 24).toByte(), (v ushr 16).toByte(), (v ushr 8).toByte(), v.toByte())
    }
}
